"""Hermes cron: use only the Codex subscription, never the manual DeepSeek key."""
import json
import socket
import subprocess
import sys
from agent.auxiliary_client import call_llm
sys.path.insert(0,'/opt/anden')
from scheduled_analysis import peer, receive, send


def update():
    from pathlib import Path
    marker=Path('/run/anden-docker/pid')
    docker=marker.exists()
    pid=int(marker.read_text() if docker else subprocess.check_output(['systemctl','show','anden.service','-p','MainPID','--value']))
    with socket.socket(socket.AF_UNIX) as conn:
        conn.settimeout(200)
        conn.connect('\0anden-analysis-'+str(1 if docker else pid))
        if not pid or peer(conn)[0]!=pid or (docker and peer(conn)[1]!=10001):
            raise RuntimeError('Unexpected server')
        with conn.makefile('rwb') as stream:
            send(stream,{'action':'analyze'})
            while True:
                frame=receive(stream)
                if 'messages' not in frame:
                    if frame['state']!='success' or frame['lastModel']!='gpt-6.2-sol':
                        raise RuntimeError(frame['message'])
                    return frame
                route={}
                result=call_llm(provider='openai-codex',model='gpt-6.2-sol',messages=frame['messages'],
                                timeout=135,route_info=route,reasoning_config={'enabled':True,'effort':'medium'})
                if route.get('provider')!='openai-codex' or result.model!='gpt-6.2-sol':
                    raise RuntimeError('Wrong model')
                send(stream,{'items':json.loads(result.choices[0].message.content)['items']})


if __name__=='__main__':
    try:
        status=update()
    except Exception as error:
        print('Andén: сбой обновления через GPT-6.2 Sol:',type(error).__name__,file=sys.stderr)
        sys.exit(1)
    if '--check' in sys.argv:
        print(json.dumps(status,ensure_ascii=False))
