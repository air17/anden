"""One active browser key. Only a local operator can issue a replacement link."""
import base64, hashlib, json, os, re, secrets, sqlite3, time
from contextlib import closing
from pathlib import Path
from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec, utils

ACTIONS = ('enroll','status','monitor','catalogues','bus_catalogues','gtfs','board','all','saveKey','deleteKey','saveEmt','deleteEmt','setMapVersion','setArrivalCache','setRefreshOverride','refreshBoard','analyze')


def issue(directory):
    token = secrets.token_urlsafe(32)
    path = directory / ('invite-'+secrets.token_hex(8))
    with path.open('x') as out:
        out.write(hashlib.sha256(token.encode()).hexdigest())
    path.chmod(0o644)  # Only digest; parent is the service's private 0700 directory.
    path.replace(directory/'invite.sha256')
    return token


class Device:
    def __init__(self, directory):
        self.directory = directory
        self.db = directory/'device.sqlite3'
        with closing(sqlite3.connect(self.db)) as db:
            db.executescript('''CREATE TABLE IF NOT EXISTS owner(id INTEGER PRIMARY KEY, public TEXT, used TEXT);
                CREATE TABLE IF NOT EXISTS seen(nonce TEXT PRIMARY KEY, expires INTEGER);
                CREATE TABLE IF NOT EXISTS refresh_override(id INTEGER PRIMARY KEY, enabled INTEGER NOT NULL);''')

    def refresh_override(self):
        try:
            with closing(sqlite3.connect(self.db)) as db:
                row=db.execute('SELECT enabled FROM refresh_override WHERE id=1').fetchone()
                return bool(row and row[0]==1)
        except sqlite3.Error:
            return False

    def authorize_refresh(self, raw, path):
        # The signature is single-use, tied to this exact request, and only
        # usable while the enrolled owner has enabled this server-side option.
        if not isinstance(raw,str) or not 0<len(raw)<=1024:
            return False
        try:
            data=json.loads(raw)
            if not isinstance(data,dict) or data.get('action')!='refreshBoard' or data.get('token')!=path:
                return False
            return self.authorize(data,allow_refresh=True)
        except (ValueError,TypeError,RecursionError):
            return False

    def authorize(self, data, allow_refresh=False):
        try:
            action,ts,nonce,pub,token,sig = (data[k] for k in ('action','ts','nonce','public','token','signature'))
            now = int(time.time())
            if (action not in ACTIONS or type(ts) is not int or abs(ts-now)>120
                    or not re.fullmatch('[a-f0-9]{32}',nonce) or not isinstance(token,str)
                    or (action=='refreshBoard' and not allow_refresh)
                    or (action=='setRefreshOverride' and token not in ('0','1'))):
                return False
            raw = base64.b64decode(sig,validate=True)
            if len(raw)!=64:
                return False
            key = ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(),base64.b64decode(pub,validate=True))
            msg = f'anden:1:{action}:{ts}:{nonce}:{pub}:{token}'.encode()
            der = utils.encode_dss_signature(int.from_bytes(raw[:32],'big'),int.from_bytes(raw[32:],'big'))
            key.verify(der,msg,ec.ECDSA(hashes.SHA256()))
            with closing(sqlite3.connect(self.db)) as db, db:
                db.execute('BEGIN IMMEDIATE')
                owner = db.execute('SELECT public,used FROM owner WHERE id=1').fetchone()
                if action=='enroll':
                    invite = self.directory/'invite.sha256'
                    digest = hashlib.sha256(token.encode()).hexdigest()
                    if (not re.fullmatch('[a-zA-Z0-9_-]{43}',token) or not 0<=time.time()-invite.stat().st_mtime<86400
                            or not secrets.compare_digest(invite.read_text(),digest) or (owner and owner[1]==digest)):
                        return False
                    db.execute('INSERT OR REPLACE INTO owner VALUES(1,?,?)',(pub,digest))
                    db.execute('DELETE FROM refresh_override')
                elif not owner or pub!=owner[0] or (token and action not in ('saveKey','saveEmt','setMapVersion','setArrivalCache','setRefreshOverride','refreshBoard')):
                    return False
                if action=='refreshBoard':
                    enabled=db.execute('SELECT enabled FROM refresh_override WHERE id=1').fetchone()
                    if not enabled or enabled[0]!=1:
                        return False
                db.execute('DELETE FROM seen WHERE expires<?',(now,))
                db.execute('INSERT INTO seen VALUES(?,?)',(nonce,ts+120))
                if action=='setRefreshOverride':
                    db.execute('INSERT OR REPLACE INTO refresh_override VALUES(1,?)',(int(token),))
                return True
        except (InvalidSignature,ValueError,TypeError,KeyError,OSError,sqlite3.Error):
            return False


def handle(handler):
    handler.close_connection = True
    control = getattr(handler.server,'control',None)
    if (handler.path!='/api/admin' or not control or handler.headers.get('Origin')!=control.origin
            or handler.headers.get('Content-Type')!='application/json' or handler.headers.get('Transfer-Encoding')):
        return handler.json_response(403,{'error':'Forbidden'})
    try:
        size = int(handler.headers.get('Content-Length','0'))
        if not 0<size<=2048:
            raise ValueError
        handler.connection.settimeout(5)
        data = json.loads(handler.rfile.read(size))
        if not isinstance(data,dict) or not control.device.authorize(data):
            raise ValueError
    except (ValueError,OSError,RecursionError):
        return handler.json_response(403,{'error':'Forbidden'})
    try:
        result=control.run(data['action'],data['token'] if data['action'] in ('saveKey','saveEmt','setMapVersion','setArrivalCache') else '')
    except (ValueError,OSError) as exc:
        if data['action'] not in ('saveEmt','deleteEmt','setMapVersion','setArrivalCache'): raise
        message={'setMapVersion':'Cannot update map version','setArrivalCache':'Cannot update arrival cache'}.get(data['action'],'Cannot update EMT credentials')
        return handler.json_response(400 if isinstance(exc,ValueError) else 503,{'error':message})
    return handler.json_response(200,result)


def configured_origin():
    # Keep one origin for signed requests and enrollment links.
    return os.environ.get('ANDEN_ORIGIN') or 'http://localhost:' + os.environ.get('ANDEN_PORT','8788')


if __name__=='__main__':
    import sys
    if sys.argv[1:]!=['issue']:
        raise SystemExit('Usage: admin_control.py issue')
    os.umask(0o077)
    print(configured_origin()+'/#activate='+issue(Path(os.environ.get('ANDEN_STATE','/var/lib/anden'))))
