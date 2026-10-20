import test,{mock} from 'node:test';
import assert from 'node:assert/strict';
import dnsPromises from 'node:dns/promises';
import https from 'node:https';
import {syncBuiltinESMExports} from 'node:module';
import {isBlockedAddress,requestUcpJson} from '../packages/contracts/ucp/remote.ts';

test('IPv6 forms that embed a blocked IPv4 address are blocked like the IPv4 address itself',()=>{
  for(const address of ['::ffff:127.0.0.1','::ffff:7f00:1','0:0:0:0:0:ffff:7f00:1','::FFFF:7F00:1','::ffff:10.0.0.1','::ffff:169.254.169.254',
    '::ffff:a9fe:a9fe','::ffff:192.168.1.10','::ffff:0.0.0.0','::ffff:0:127.0.0.1',
    '64:ff9b::127.0.0.1','64:ff9b::7f00:1','64:ff9b::a9fe:a9fe','64:ff9b::10.0.0.1',
    '::127.0.0.1','::7f00:1','::10.0.0.1','2002:7f00:1::','2002:a9fe:a9fe::1','fe80::1%eth0'])
    assert.equal(isBlockedAddress(address,6),true,address);
});

test('unspecified, loopback and existing private ranges stay blocked',()=>{
  for(const [address,family] of [['::',6],['::1',6],['0.0.0.0',4],['127.0.0.1',4],['10.1.2.3',4],['169.254.169.254',4],['100.64.0.1',4],
    ['fc00::1',6],['fd12::1',6],['fe80::1',6],['ff02::1',6],['2001:db8::1',6],['64:ff9b:1::1',6]] as const)
    assert.equal(isBlockedAddress(address,family),true,address);
});

test('the reported family does not decide which rules apply, and malformed input fails closed',()=>{
  assert.equal(isBlockedAddress('127.0.0.1',6),true);
  assert.equal(isBlockedAddress('::ffff:127.0.0.1',4),true);
  for(const address of ['','localhost','not-an-ip','[::1]','1.2.3'])assert.equal(isBlockedAddress(address,4),true,address);
});

test('public addresses, including public IPv4 embedded in IPv6, remain allowed',()=>{
  for(const [address,family] of [['18.136.148.247',4],['8.8.8.8',4],['203.0.113.10',4],['2606:4700:4700::1111',6],['2a00:1450:4001::200e',6],
    ['::ffff:8.8.8.8',6],['::ffff:808:808',6],['64:ff9b::8.8.8.8',6],['2002:808:808::1',6]] as const)
    assert.equal(isBlockedAddress(address,family),false,address);
});

test('literal IP hosts are refused before any lookup, including bracketed IPv6',async()=>{
  const lookup=mock.method(dnsPromises,'lookup',async()=>{throw new Error('lookup_must_not_run');});
  syncBuiltinESMExports();
  try{
    for(const url of ['https://127.0.0.1/','https://2130706433/','https://0x7f.1/','https://[::1]/','https://[::ffff:127.0.0.1]/',
      'https://[::ffff:7f00:1]/','https://[64:ff9b::a9fe:a9fe]/','https://[2606:4700:4700::1111]/','https://8.8.8.8/'])
      await assert.rejects(requestUcpJson(url,'GET'),/^Error: invalid_ucp_profile_url$/,url);
    assert.equal(lookup.mock.callCount(),0);
  }finally{lookup.mock.restore();syncBuiltinESMExports();}
});

test('every resolved address is checked, not only the one that would be dialled',async()=>{
  let answer:{address:string;family:number}[]=[];
  const lookup=mock.method(dnsPromises,'lookup',async()=>answer);
  const request=mock.method(https,'request',()=>{throw new Error('request_must_not_run');});
  syncBuiltinESMExports();
  try{
    for(const records of [
      [{address:'203.0.113.10',family:4},{address:'10.0.0.1',family:4}],
      [{address:'10.0.0.1',family:4},{address:'203.0.113.10',family:4}],
      [{address:'203.0.113.10',family:4},{address:'::ffff:127.0.0.1',family:6}],
      [{address:'203.0.113.10',family:4},{address:'64:ff9b::a9fe:a9fe',family:6}],
      [{address:'2606:4700:4700::1111',family:6},{address:'::1',family:6}],
      [{address:'::ffff:169.254.169.254',family:6}],
      [],
    ]){
      answer=records;
      await assert.rejects(requestUcpJson('https://profile.example/.well-known/ucp','GET'),/^Error: unsafe_ucp_profile_address$/,JSON.stringify(records));
    }
    assert.equal(request.mock.callCount(),0);
  }finally{lookup.mock.restore();request.mock.restore();syncBuiltinESMExports();}
});
