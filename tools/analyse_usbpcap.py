"""Liste les rapports feature de 64 octets d'une capture USBPcap (convertie en .pcap).

    tshark -r capture.pcapng -F pcap -w capture.pcap
    python3 tools/analyse_usbpcap.py capture.pcap [-r]   # -r : réponses aussi
"""
import struct, sys
f=open(sys.argv[1],'rb').read()
off=24; t0=None; out=[]
while off < len(f):
  ts,tu,incl,orig=struct.unpack_from('<IIII',f,off); off+=16
  pkt=f[off:off+incl]; off+=incl
  hl=struct.unpack_from('<H',pkt,0)[0]; info=pkt[16]; bus,dev=struct.unpack_from('<HH',pkt,17); tt=pkt[22]
  t=ts+tu/1e6; t0=t0 or t
  if tt!=2: continue
  data=pkt[hl:]
  if len(data)==64: out.append((t-t0,dev,'RSP',data))
  elif len(data)==72: out.append((t-t0,dev,'SET',data[8:]))
for t,dev,k,d in out:
  if k=='SET' or '-r' in sys.argv:
    print(f"{t:7.3f} d{dev} {k} {d[1]:02x}/{d[2]:02x}/{d[3]:02x} p{d[6]} | {d[7:40].hex(' ')} | {d[40:62].hex(' ')}")
