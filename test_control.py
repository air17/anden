import tempfile,unittest,base64,time,secrets
from pathlib import Path
from cryptography.hazmat.primitives.asymmetric import ec,utils
from cryptography.hazmat.primitives import hashes,serialization
from admin_control import Device, issue

class ControlTest(unittest.TestCase):
    def setUp(self):
        d=tempfile.TemporaryDirectory();self.addCleanup(d.cleanup)
        self.path=Path(d.name); self.device=Device(self.path)
        self.token=issue(self.path)
        self.key=ec.generate_private_key(ec.SECP256R1())
    def signed(self,action='status',token='',offset=0):
        pub=base64.b64encode(self.key.public_key().public_bytes(serialization.Encoding.X962,serialization.PublicFormat.UncompressedPoint)).decode()
        nonce=secrets.token_hex(16); ts=int(time.time())+offset
        msg=f'anden:1:{action}:{ts}:{nonce}:{pub}:{token}'.encode()
        r,s=utils.decode_dss_signature(self.key.sign(msg,ec.ECDSA(hashes.SHA256())))
        return dict(action=action,token=token,public=pub,ts=ts,nonce=nonce,signature=base64.b64encode(r.to_bytes(32,'big')+s.to_bytes(32,'big')).decode())
    def test_key_binding(self):
        value='sk-'+'a'*32
        self.assertFalse(self.device.authorize(self.signed('saveKey',value)))
        self.assertTrue(self.device.authorize(self.signed('enroll',self.token)))
        req=self.signed('saveKey',value)
        self.assertFalse(self.device.authorize(dict(req,token=value+'b')))
        self.assertTrue(self.device.authorize(req))
        self.assertFalse(self.device.authorize(req))
        self.assertFalse(self.device.authorize(self.signed('analyze',value)))
        self.assertTrue(self.device.authorize(self.signed('analyze')))
        self.assertTrue(self.device.authorize(self.signed('deleteKey')))
        requested=self.signed('setMapVersion','1.9.4')
        self.assertFalse(self.device.authorize(dict(requested,token='2.0.0-beta.6')))
        self.assertTrue(self.device.authorize(requested))
        self.assertFalse(self.device.authorize(requested))
    def test_device(self):
        self.assertFalse(self.device.authorize(self.signed()))
        self.assertFalse(self.device.authorize(self.signed('enroll','a'*43)))
        self.assertTrue(self.device.authorize(self.signed('enroll',self.token)))
        self.assertFalse(self.device.authorize(self.signed('enroll',self.token)))
        request=self.signed('all');self.assertTrue(self.device.authorize(request))
        self.assertFalse(Device(self.path).authorize(request))
        self.assertTrue(Device(self.path).authorize(self.signed()))
        self.assertFalse(self.device.authorize(dict(self.signed(),action='all')))
        self.assertFalse(self.device.authorize(self.signed(offset=-500)))
        self.key=ec.generate_private_key(ec.SECP256R1())
        self.assertFalse(self.device.authorize(self.signed()))
        self.assertFalse(self.device.authorize(self.signed('enroll',self.token)))
        self.assertTrue(self.device.authorize(self.signed('enroll',issue(self.path))))
