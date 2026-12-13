"""Writes the bundled replay fixtures. All data is synthetic and fictional:
LAB-* hosts, .invalid domains, 192.0.2.0/24 documentation addresses, C:\\Lab paths."""
import json, csv, io, os
from xml.sax.saxutils import escape, quoteattr
L = 'C:\\Lab\\'
evs = []
def add(t, eid, host, label, rid, **f):
    evs.append(dict(EventID=eid, Computer=host, UtcTime='2026-01-12 10:%02d:%02d.000' % divmod(t, 60), EventRecordID=str(rid), label=label, **f))
G = lambda n: '{0000aaaa-0000-0000-0000-%012d}' % n
add(0, 1, 'LAB-WS01', 'benign', 101, Image=L+'Explorer.exe', ParentImage=L+'Userinit.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(1), ParentProcessGuid=G(0), CommandLine=L+'Explorer.exe')
add(20, 1, 'LAB-WS01', 'benign', 102, Image=L+'Notepad.exe', ParentImage=L+'Explorer.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(2), ParentProcessGuid=G(1), CommandLine=L+'Notepad.exe C:\\Users\\alex.demo\\notes.txt')
add(35, 22, 'LAB-SRV01', 'benign', 201, Image=L+'Updater\\ExampleAppUpdater.exe', QueryName='updates.example-lab.invalid', User='LAB\\svc-software', ProcessGuid=G(3))
add(40, 11, 'LAB-SRV01', 'benign', 202, Image=L+'Updater\\ExampleAppUpdater.exe', TargetFilename=L+'Cache\\update-1.tmp', User='LAB\\svc-software', ProcessGuid=G(3))
add(52, 13, 'LAB-SRV01', 'benign', 203, Image=L+'Updater\\ExampleAppUpdater.exe', TargetObject='HKLM\\SOFTWARE\\ExampleApp\\Version', Details='fictional version 4.2', User='LAB\\svc-software', ProcessGuid=G(3))
add(60, 1, 'LAB-WS01', 'benign', 103, Image=L+'ExampleApp.exe', ParentImage=L+'Explorer.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(4), ParentProcessGuid=G(1), CommandLine='"'+L+'ExampleApp.exe" --open-recent')
add(75, 1, 'LAB-WS02', 'suspicious', 301, Image=L+'ExampleApp.exe', ParentImage=L+'DocViewer.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(10), ParentProcessGuid=G(9), CommandLine='"'+L+'ExampleApp.exe" --license-key=DEMO-0000-FAKE-KEY')
add(90, 1, 'LAB-WS02', 'suspicious', 302, Image=L+'TaskLister.exe', ParentImage=L+'ExampleApp.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(11), ParentProcessGuid=G(10), CommandLine=L+'TaskLister.exe /summary')
add(100, 1, 'LAB-WS02', 'suspicious', 303, Image=L+'FileBrowser.exe', ParentImage=L+'ExampleApp.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(12), ParentProcessGuid=G(10), CommandLine=L+'FileBrowser.exe /list C:\\Users\\alex.demo\\Documents')
add(110, 11, 'LAB-WS02', 'suspicious', 304, Image=L+'ExampleApp.exe', TargetFilename=L+'Staging\\inventory-1.tmp', User='LAB\\alex.demo', ProcessGuid=G(10))
add(118, 12, 'LAB-WS02', 'suspicious', 305, Image=L+'ExampleApp.exe', TargetObject='HKCU\\SOFTWARE\\ExampleLab\\Inventory', User='LAB\\alex.demo', ProcessGuid=G(10))
add(125, 13, 'LAB-WS02', 'suspicious', 306, Image=L+'ExampleApp.exe', TargetObject='HKCU\\SOFTWARE\\ExampleLab\\Inventory\\LastRun', Details='fictional marker 1', User='LAB\\alex.demo', ProcessGuid=G(10))
add(140, 22, 'LAB-WS02', 'suspicious', 307, Image=L+'ExampleApp.exe', QueryName='inventory-sink.example-lab.invalid', User='LAB\\alex.demo', ProcessGuid=G(10))
add(142, 3, 'LAB-WS02', 'suspicious', 308, Image=L+'ExampleApp.exe', DestinationHostname='inventory-sink.example-lab.invalid', DestinationIp='192.0.2.10', DestinationPort='443', Protocol='tcp', Initiated='true', User='LAB\\alex.demo', ProcessGuid=G(10))
add(150, 1, 'LAB-WS01', 'benign', 104, Image=L+'ExampleApp.exe', ParentImage=L+'SoftwareCenter.exe', User='LAB\\svc-software', IntegrityLevel='System', ProcessGuid=G(5), ParentProcessGuid=G(6), CommandLine='"'+L+'ExampleApp.exe" --self-check')
add(165, 3, 'LAB-SRV01', 'benign', 204, Image=L+'Updater\\ExampleAppUpdater.exe', DestinationHostname='updates.example-lab.invalid', DestinationIp='192.0.2.20', DestinationPort='443', Protocol='tcp', Initiated='true', User='LAB\\svc-software', ProcessGuid=G(3))
add(170, 5, 'LAB-WS01', 'benign', 105, Image=L+'Notepad.exe', User='LAB\\alex.demo', ProcessGuid=G(2))
add(180, 1, 'LAB-WS01', 'benign', 106, Image=L+'TaskLister.exe', ParentImage=L+'Explorer.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(7), ParentProcessGuid=G(1), CommandLine=L+'TaskLister.exe')
add(181, 1, 'LAB-WS01', 'benign', 106, Image=L+'TaskLister.exe', ParentImage=L+'Explorer.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(7), ParentProcessGuid=G(1), CommandLine=L+'TaskLister.exe')  # duplicate record id
add(200, 11, 'LAB-WS01', 'benign', 107, Image=L+'Notepad.exe', TargetFilename='C:\\Users\\alex.demo\\notes.txt', User='LAB\\alex.demo', ProcessGuid=G(2))
add(215, 1, 'LAB-WS02', 'suspicious', 309, Image=L+'ScriptHost.exe', ParentImage=L+'ExampleApp.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(13), ParentProcessGuid=G(10), CommandLine=L+'ScriptHost.exe /concept-placeholder')
add(230, 1, 'LAB-WS02', 'benign', 310, Image=L+'Notepad.exe', ParentImage=L+'Explorer.exe', User='LAB\\alex.demo', IntegrityLevel='Medium', ProcessGuid=G(14), ParentProcessGuid=G(15))

out = os.path.join(os.path.dirname(__file__), '..', 'fixtures')
note = 'Synthetic PURPLELAB replay fixture. Fictional hosts, users, paths and .invalid domains. Not a real Windows log.'
# NDJSON in Winlogbeat-like shape
with open(os.path.join(out, 'replay-winlogbeat.ndjson'), 'w') as fh:
    for e in evs:
        data = {k: v for k, v in e.items() if k not in ('EventID', 'Computer', 'EventRecordID', 'label')}
        fh.write(json.dumps({'@timestamp': e['UtcTime'].replace(' ', 'T') + 'Z', 'label': e['label'], '_note': note,
                             'winlog': {'event_id': e['EventID'], 'computer_name': e['Computer'], 'record_id': int(e['EventRecordID']), 'provider_name': 'Microsoft-Windows-Sysmon', 'event_data': data}}) + '\n')
# CSV flat
cols = ['EventID', 'Computer', 'UtcTime', 'EventRecordID', 'label', 'Image', 'ParentImage', 'User', 'IntegrityLevel', 'CommandLine', 'TargetFilename', 'QueryName', 'TargetObject', 'Details',
        'DestinationHostname', 'DestinationIp', 'DestinationPort', 'Protocol', 'Initiated', 'ProcessGuid', 'ParentProcessGuid']
buf = io.StringIO(); w = csv.writer(buf, lineterminator='\n'); w.writerow(cols)
for e in evs: w.writerow([e.get(c, '') for c in cols])
open(os.path.join(out, 'replay-flat.csv'), 'w').write(buf.getvalue())
# XML in Event Viewer export shape (no DOCTYPE, no entities beyond the five built-ins)
x = ['<?xml version="1.0" encoding="UTF-8"?>', '<!-- ' + note + ' -->', '<Events>']
for e in evs:
    x.append('<Event xmlns="http://schemas.microsoft.com/win/2004/08/events/event"><System><Provider Name="Microsoft-Windows-Sysmon"/>'
             '<EventID>%d</EventID><TimeCreated SystemTime=%s/><EventRecordID>%s</EventRecordID><Computer>%s</Computer></System><EventData>' %
             (e['EventID'], quoteattr(e['UtcTime'].replace(' ', 'T') + 'Z'), e['EventRecordID'], escape(e['Computer'])) +
             ''.join('<Data Name=%s>%s</Data>' % (quoteattr(k), escape(str(v))) for k, v in e.items() if k not in ('EventID', 'Computer', 'EventRecordID', 'label')) + '</EventData></Event>')
x.append('</Events>')
open(os.path.join(out, 'replay-eventviewer.xml'), 'w').write('\n'.join(x) + '\n')
print(len(evs), 'events')
