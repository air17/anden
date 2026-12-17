"""Local-only Linux RPC. Only the configured scheduler UID can submit model answers."""
import json
import os
import socket
import struct
import threading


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


def listen(http,uid):
    server=socket.socket(socket.AF_UNIX)
    server.bind('\0anden-analysis-'+str(os.getpid()))
    server.listen(4)
    def serve():
        while True:
            conn,_=server.accept()
            with conn:
                if peer(conn)[1]!=uid:
                    continue
                try:
                    conn.settimeout(180)
                    with conn.makefile('rwb') as stream:
                        if receive(stream)!={'action':'analyze'}:
                            continue
                        ai=http.control.analysis
                        def ask(messages):
                            send(stream,{'messages':messages})
                            return receive(stream)['items']
                        http.control.reload()
                        ai.scheduled(http.incidents,ask)
                        status=ai.status()
                        send(stream,{k:status[k] for k in ('state','updatedAt','count','message','lastModel')})
                except Exception:
                    # No credentials or model payloads in service logs.
                    continue
    threading.Thread(target=serve,daemon=True).start()
