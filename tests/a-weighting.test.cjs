'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const worklet = fs.readFileSync(path.join(__dirname, '..', 'a-weighting-worklet.js'), 'utf8');
function meter(fs = 48000) {
  class FakeAudioWorkletProcessor {
    constructor() {
      this.port = { messages: [], onmessage: null, postMessage(message) { this.messages.push(message); } };
    }
  }
  let Class = null;
  new Function('AudioWorkletProcessor', 'sampleRate', 'registerProcessor', worklet)(
    FakeAudioWorkletProcessor, fs, (name, Processor) => {
      assert.equal(name, 'noise-a-meter-v5');
      Class = Processor;
    }
  );
  assert.ok(Class);
  return new Class();
}
function processSine(instance, fs, frequency, seconds, amplitude = 0.1) {
  const blocks = Math.ceil(fs * seconds / 128);
  const output = [new Float32Array(128)];
  for (let block = 0; block < blocks; block++) {
    const wave = new Float32Array(128);
    for (let i = 0; i < wave.length; i++) {
      const sample = block * 128 + i;
      wave[i] = amplitude * Math.sin((2 * Math.PI * frequency * sample) / fs);
    }
    assert.equal(instance.process([[wave]], [output]), true);
    assert.ok(output[0].every(v => v === 0), 'silent processing must never feed the mic back to speakers');
  }
}
function levelAt(fs, freq) {
  const m = meter(fs);
  processSine(m, fs, freq, 0.6);
  const values = m.port.messages.filter(p => p.type === 'level').map(p => p.dbfsA);
  return values[values.length - 1];
}

test('A-weighting filter matches reference curve near key bands (44.1 and 48 kHz)', () => {
  for (const fs of [44100, 48000]) {
    const unity = levelAt(fs, 1000);
    assert.ok(Math.abs(unity - (-23.0103)) < 0.16, `1 kHz normalization failed at ${fs}: ${unity}`);
    const bands = [
      [125, -16.2], [250, -8.67], [500, -3.25], [2000, 1.20],
      [4000, 0.95], [8000, -1.6]
    ];
    for (const [freq, expected] of bands) {
      const value = levelAt(fs, freq) - unity;
      assert.ok(Math.abs(value - expected) < 0.45, `${freq} Hz at ${fs}: ${value} instead of ${expected}`);
    }
  }
});

test('20-second A-weighted measurement integrates continuous samples, not sparse analyser snapshots', () => {
  const fs = 48000, m = meter(fs);
  m.port.onmessage({ data: { type: 'beginMeasurement', id: 13 } });
  processSine(m, fs, 1000, 20);
  const rows = m.port.messages.filter(p => p.type === 'measurement');
  assert.equal(rows.length, 1);
  assert.equal(rows[0].id, 13);
  assert.equal(rows[0].seconds, 20);
  assert.ok(Math.abs(rows[0].dbfsA - (-23.01)) < 0.1);
  assert.ok(m.port.messages.every(p => !('audio' in p) && !('samples' in p)));
});

test('an interrupted reference measurement cannot be stored by the worklet', () => {
  const fs = 44100, m = meter(fs);
  m.port.onmessage({ data: { type: 'beginMeasurement', id: 8 } });
  processSine(m, fs, 1000, 3);
  m.port.onmessage({ data: { type: 'cancelMeasurement' } });
  processSine(m, fs, 1000, 21);
  assert.equal(m.port.messages.filter(p => p.type === 'measurement').length, 0);
});

test('processor tolerates disconnected microphone input while keeping its silent output', () => {
  const m = meter(48000);
  assert.equal(m.process([], [[new Float32Array(128)]]), true);
  assert.equal(m.port.messages[0].type, 'ready');
  assert.equal(m.port.messages[0].sampleRate, 48000);
});

function analogA(f){const q=f*f;return 20*Math.log10((12194.217**2*q*q)/((q+20.598997**2)*Math.sqrt((q+107.65265**2)*(q+737.86223**2))*(q+12194.217**2)))+2;}
test('numeric A response is stable across 16–96 kHz in speech-relevant 63–4000 Hz band',()=>{
 for(const fs of [16000,22050,32000,44100,48000,96000]){
  const unity=levelAt(fs,1000);
  for(const f of [63,125,250,500,2000,3150,4000]){
   const actual=levelAt(fs,f)-unity;
   assert.ok(Math.abs(actual-analogA(f))<0.7,fs+' Hz sample / band '+f+' actual '+actual);
  }
 }
});
test('mixed speech-band tones and stepped amplitudes integrate raw and A energy over same exact 20s',()=>{
 const fs=48000,m=meter(fs),tones=[[125,.04],[500,.07],[1000,.08],[2000,.035],[4000,.02]];
 m.port.onmessage({data:{type:'beginMeasurement',id:55}});
 const total=fs*20;
 for(let off=0;off<total;off+=128){
  const block=new Float32Array(Math.min(128,total-off));
  for(let i=0;i<block.length;i++){
    const t=(off+i)/fs,amp=t<10?.5:1.0;
    for(const [f,a] of tones)block[i]+=amp*a*Math.sin(2*Math.PI*f*t);
  }
  m.process([[block]],[[new Float32Array(block.length)]]);
 }
 const result=m.port.messages.filter(x=>x.type==='measurement').at(-1);
 assert.equal(result.seconds,20);assert.equal(result.id,55);
 const raw=10*Math.log10(.625*tones.reduce((s,[f,a])=>s+a*a/2,0));
 const A=10*Math.log10(.625*tones.reduce((s,[f,a])=>s+a*a/2*10**(analogA(f)/10),0));
 assert.ok(Math.abs(result.rawDbfs-raw)<.03,JSON.stringify(result));assert.ok(Math.abs(result.dbfsA-A)<.15,JSON.stringify(result));
});
test('stereo antiphase does not cancel mic energy, missing block invalidates capture with no late result',()=>{
 const fs=48000,m=meter(fs);m.port.onmessage({data:{type:'beginMeasurement',id:6}});
 for(let block=0;block<Math.ceil(fs*20/128);block++){
  const a=Float32Array.from({length:128},(_,i)=>.1*Math.sin(2*Math.PI*1000*(block*128+i)/fs));
  m.process([[a,a.map(x=>-x)]],[[new Float32Array(128)]]);
 }
 const row=m.port.messages.find(x=>x.type==='measurement');assert.ok(Math.abs(row.rawDbfs+23.0103)<.03);assert.ok(Math.abs(row.dbfsA+23.0103)<.1);
 m.port.onmessage({data:{type:'beginMeasurement',id:7}});m.process([],[[new Float32Array(128)]]);
 assert.ok(m.port.messages.some(x=>x.type==='measurementInterrupted'&&x.id===7));
 processSine(m,fs,1000,21);assert.ok(!m.port.messages.some(x=>x.type==='measurement'&&x.id===7));
});
