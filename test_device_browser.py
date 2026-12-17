"""Run signed admin tests against a temporary private directory, never production."""
import os,subprocess,tempfile,threading
from pathlib import Path
from server import make_server
from operations import Control
from admin_control import issue

class EmptyFeed:
    def get(self, network):return {'updatedAt':None,'alerts':[],'stale':True}
    request=get
    def refresh(self):pass

if __name__=='__main__':
    with tempfile.TemporaryDirectory() as tmp, make_server(port=0) as http:
        origin='http://127.0.0.1:'+str(http.server_port)
        state=Path(tmp)
        http.control=Control(http,state,origin)
        http.incidents=EmptyFeed()
        threading.Thread(target=http.serve_forever,daemon=True).start()
        subprocess.run(['npx','playwright','test','tests/device.spec.cjs','--reporter=dot'],check=True,
                       env={**os.environ,'APP_URL':origin,'ANDEN_TEST_TOKEN':issue(state)})
        assert all((state/('refresh-'+k)).exists() for k in ('catalogues','gtfs'))
        http.shutdown()
