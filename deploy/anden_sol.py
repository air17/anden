"""Hermes cron: use only the Codex subscription, never the manual DeepSeek key."""
import json
import socket
import struct
import sys
from agent.auxiliary_client import call_llm


def peer(sock):
    return struct.unpack('3i',sock.getsockopt(socket.SOL_SOCKET,socket.SO_PEERCRED,12))


def send(stream,data):
    stream.write(json.dumps(data,ensure_ascii=False).encode()+b'\n')
    stream.flush()


def receive(stream):
    line=stream.readline(1000001)
    if not line.endswith(b'\n') or len(line)>1000000:
        raise ValueError('Invalid scheduler frame')
    return json.loads(line)


def update():
    from pathlib import Path
    pid=int(Path('/run/anden-docker/pid').read_text())
    with socket.socket(socket.AF_UNIX) as conn:
        conn.settimeout(200)
        conn.connect('\0anden-analysis-1')
        if not pid or peer(conn)[:2] != (pid,10001):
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