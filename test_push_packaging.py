"""Exercise the installed Web Push libraries without contacting a push service."""
import json
from pathlib import Path
from tempfile import TemporaryDirectory
import unittest
from unittest.mock import patch

from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec
import http_ece
import requests

from push_service import Sender, encode


class PushPackaging(unittest.TestCase):
    def test_real_vapid_and_encryption_never_follow_redirect(self):
        receiver = ec.generate_private_key(ec.SECP256R1())
        receiver_public = receiver.public_key().public_bytes(
            serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
        auth = bytes(range(16))
        subscription = {
            'endpoint': 'https://fcm.googleapis.com/fcm/send/ci-fixture-only',
            'keys': {'p256dh': encode(receiver_public), 'auth': encode(auth)},
        }
        message = {'title': 'Andén', 'body': 'Испытание', 'network': 'metro', 'station': '410'}
        fake_response = requests.Response()
        fake_response.status_code = 201
        fake_response._content = b''
        with TemporaryDirectory() as directory:
            vapid_key = ec.generate_private_key(ec.SECP256R1())
            pem = Path(directory) / 'fixture.pem'
            pem.write_bytes(vapid_key.private_bytes(
                serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                serialization.NoEncryption()))
            # Requests performs no real transmission. A guard also prevents accidental
            # network access if the implementation starts bypassing Session.request.
            with patch('requests.adapters.HTTPAdapter.send', side_effect=AssertionError('network forbidden')):
                with patch('requests.sessions.Session.request', return_value=fake_response) as post:
                    status = Sender(pem, 'mailto:ci@example.com')(subscription, message, 60)

        self.assertEqual(status, 201)
        post.assert_called_once()
        method, url = post.call_args.args
        self.assertEqual(method.upper(), 'POST')
        self.assertEqual(url, subscription['endpoint'])
        data = post.call_args.kwargs
        self.assertIs(data['allow_redirects'], False)
        self.assertGreater(data['timeout'], 0)
        headers = data['headers']
        self.assertEqual(headers['ttl'], '60')
        self.assertEqual(headers['content-encoding'], 'aes128gcm')
        self.assertTrue(headers['authorization'].lower().startswith('vapid '))
        decrypted = http_ece.decrypt(data['data'], private_key=receiver, auth_secret=auth, version='aes128gcm')
        self.assertEqual(json.loads(decrypted), message)
