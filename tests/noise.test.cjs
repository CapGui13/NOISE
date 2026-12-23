'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const html = fs.readFileSync(path.join(__dirname, '..', 'index.html'), 'utf8');
const code = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
assert.ok(code, 'NOISE must contain an inline script');

function simulator(options = {}) {
  const data = {
    elements: {}, timers: new Map(), events: {}, time: 0,
    contexts: 0, streams: 0, stops: 0, oscillators: 0, pending: [],
    storage: Object.assign(
      options.storedThreshold === undefined ? {} : { noise_threshold: String(options.storedThreshold) },
      options.showEstimatedDb === undefined ? {} : { noise_showEstimatedDb: String(options.showEstimatedDb) }, options.storage||{}
    )
  };
  let hidden = false, frame = null, timerId = 0;
  const canvas = { clearRect() {}, beginPath() {}, moveTo() {}, lineTo() {}, stroke() {}, setLineDash() {} };
  const initial = { threshold: '55', delay: '4', cooldown: '60', volume: '80', sound: 'loud' };
  const minimums = { threshold: '10', delay: '2', cooldown: '15', volume: '10' };
  const maximums = { threshold: '95', delay: '15', cooldown: '300', volume: '100' };
  const document = {
    get hidden() { return hidden; },
    addEventListener(name, cb) { data.events[name] = cb; },
    getElementById(id) {
      if (!data.elements[id]) {
        data.elements[id] = {
          value: initial[id] || '', min: minimums[id] || '0', max: maximums[id] || '100',
          disabled: ['stop', 'calibrate', 'capture','measureCancel','measureStart','saveReference','nioshValue'].includes(id), textContent: '',
          className: '', style: {}, width: 600, height: 144, listeners: {},
          addEventListener(name, cb) { this.listeners[name] = cb; },
          getContext() { return canvas; }
        };
      }
      return data.elements[id];
    }
  };
  function AudioContext() {
    data.contexts++;
    let audioState = 'running';
    const instance={
      audioWorklet: options.worklet ? {
        addModule(url) {
          data.workletModuleUrl = url;
          return options.failWorklet ? Promise.reject(new Error('simulated AudioWorklet load failure')) : Promise.resolve();
        }
      } : undefined,
      get state() { return audioState; },
      get currentTime() { return data.time / 1000; },
      sampleRate:48000,
      setState(s) { audioState=s; if(instance.onstatechange)instance.onstatechange(); },
      destination: {},
      resume() { audioState = 'running'; return Promise.resolve(); },
      close() { audioState = 'closed'; return Promise.resolve(); },
      createMediaStreamSource() { return { connect() {}, disconnect() {} }; },
      createAnalyser() {
        return { fftSize: 2048, connect() {}, disconnect() {},
          getFloatTimeDomainData(arr) { arr.fill(data.syntheticRms ?? options.rms ?? 0.4); } };
      },
      createOscillator() {
        if (options.failSound) throw Error('Output device unavailable');
        return { frequency: { setValueAtTime() {} }, connect() {},
          start() { data.oscillators++; }, stop() {} };
      },
      createGain() {
        return { gain: { setValueAtTime() {}, exponentialRampToValueAtTime() {} }, connect() {} };
      }
    };data.audioContext=instance;return instance;
  }
  function makeStream() {
    data.streams++;
    let live = true;
    const track = { onended: null, getSettings(){return options.settings||{}}, stop() { if (live) data.stops++; live = false; } };
    return { get active() { return live; }, getTracks() { return [track]; }, getAudioTracks() { return [track]; } };
  }
  const navigator = {
    clipboard: { writeText(value) { data.copiedText = value; return Promise.resolve(); } },
    mediaDevices: {
      getUserMedia() {
        if (options.pendingMicro) return new Promise(resolve => data.pending.push(resolve));
        return Promise.resolve(makeStream());
      }
    }
  };
  const window = { AudioContext, isSecureContext: true, addEventListener() {} };
  if (options.worklet) {
    window.AudioWorkletNode = class FakeAudioWorkletNode {
      constructor(ctx, name, config) {
        assert.equal(name, 'noise-a-meter-v5');
        data.weightNode = this;
        this.messages = [];
        this.port = {
          onmessage: null, messages: this.messages,
          postMessage(message) { data.weightNode.messages.push(message); },
          close() {}
        };
      }
      connect() {}
      disconnect() {}
    };
  }
  new Function(
    'document', 'window', 'navigator', 'localStorage',
    'requestAnimationFrame', 'cancelAnimationFrame', 'performance', 'setTimeout', 'clearTimeout', code
  )(
    document, window, navigator,
    { getItem(key) { return data.storage[key] ?? null; },
      setItem(key, value) { data.storage[key] = String(value); } },
    cb => { frame = cb; return 1; },
    () => { frame = null; },
    { now() { return data.time; } },
    (fn, ms) => { const id = ++timerId; data.timers.set(id, { fn, ms }); return id; },
    id => data.timers.delete(id)
  );
  data.element = id => data.elements[id];
  data.click = id => data.elements[id].listeners.click();
  data.frame = ms => { data.time = ms; if (frame) frame(ms); };
  data.hide = () => { hidden = true; data.events.visibilitychange(); };
  data.makeStream = makeStream;
  data.emitWeighted = message => {
    assert.ok(data.weightNode && data.weightNode.port.onmessage, 'weighted engine must be running');
    data.weightNode.port.onmessage({ data: message });
  };
  data.fireTimeouts = duration => {
    for (const [id, timer] of [...data.timers]) {
      if (timer.ms <= duration) { data.timers.delete(id); timer.fn(); }
    }
  };
  return data;
}

test('50 successive start/stop cycles reuse one context and release every microphone', async () => {
  const app = simulator();
  for (let i = 0; i < 50; i++) {
    await app.click('start');
    assert.equal(app.element('micLabel').textContent, '● Micro actif');
    app.click('stop');
    assert.equal(app.element('micLabel').textContent, 'Micro inactif');
  }
  assert.equal(app.contexts, 1);
  assert.equal(app.streams, app.stops);
});

test('test sound can be cancelled even while microphone permission is pending', async () => {
  const app = simulator({ pendingMicro: true });
  const running = app.click('test');
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(app.element('stop').disabled, false);
  app.click('stop');
  await running;
  const late = app.makeStream();
  app.pending.shift()(late);
  await Promise.resolve(); await Promise.resolve();
  assert.equal(app.streams, app.stops);
  assert.equal(app.element('start').disabled, false);
});

test('cancelled startup cannot resurrect an old microphone stream', async () => {
  const app = simulator({ pendingMicro: true });
  const starting = app.click('start');
  await Promise.resolve(); await Promise.resolve();
  app.click('stop');
  app.pending.shift()(app.makeStream());
  await starting;
  assert.equal(app.element('micLabel').textContent, 'Micro inactif');
  assert.equal(app.streams, app.stops);
});

test('hiding Safari cancels an unfinished audio test', async () => {
  const app = simulator({ pendingMicro: true });
  const running = app.click('test');
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  app.hide();
  await running;
  assert.equal(app.element('start').disabled, false);
  assert.equal(app.element('state').textContent, 'Surveillance interrompue');
});

test('a microphone permission request times out without blocking the interface', async () => {
  const app = simulator({ pendingMicro: true });
  const running = app.click('test');
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  app.fireTimeouts(15000);
  await running;
  assert.equal(app.element('start').disabled, false);
  assert.equal(app.element('test').disabled, false);
  assert.equal(app.element('stop').disabled, true);
});

test('failure to generate sound does not falsely increment alert count', async () => {
  const app = simulator({ failSound: true });
  await app.click('start');
  app.element('threshold').value = '10';
  app.element('delay').value = '2';
  for (let step = 1; step < 70; step++) app.frame(step * 160);
  assert.equal(app.element('count').textContent, '0');
});

test('saved thresholds migrate to the new relative scale without erasing preferences', () => {
  const app = simulator({ storedThreshold: 55 });
  assert.equal(Number(app.element('threshold').value), 67);
  assert.equal(app.storage.noise_scale, 'rms75');
  assert.equal(app.element('sound').value, 'loud');
});

test('20-second reference measurement averages energy and pauses noise alerts', async () => {
  const app = simulator({ rms: 0.4 });
  await app.click('start');
  app.element('threshold').value = '10';
  app.element('delay').value = '2';
  assert.equal(app.element('measureStart').disabled, false);
  app.click('measureStart');
  assert.equal(app.element('test').disabled, true);
  assert.equal(app.element('calibrate').disabled, true);
  for (let step = 1; step <= 145; step++) app.frame(step * 140);
  assert.equal(app.element('measureCancel').disabled, true);
  assert.equal(app.element('measureStart').disabled, false);
  assert.equal(app.element('measureProgress').style.width, '100%');
  assert.ok(Math.abs(Number(app.element('measureValue').textContent) - 20*Math.log10(.4)) < 0.15);
  assert.equal(app.element('measureUnit').textContent,'dBFS');
  assert.equal(app.element('count').textContent, '0', 'alarms must remain muted during the measurement');
  app.element('nioshValue').value = '73';
  app.click('saveReference');
  const rows = JSON.parse(app.storage.noise_referenceRows);
  assert.equal(rows.length, 1);
  assert.equal(rows[0].niosh, 73);
  assert.equal(rows[0].noise, 89.4);
  assert.match(app.element('measureEstimate').textContent, /Niveau acoustique non établi/);
  assert.match(app.element('referenceHistory').textContent, /NIOSH 73\.0 dB\(A\)/);
  assert.equal(app.element('threshold').value, '10', 'measurement must not change alarm threshold');
  app.click('stop');
  assert.equal(app.streams, app.stops);
});

test('cancelling a partial measurement never stores a partial reference value', async () => {
  const app = simulator();
  await app.click('start');
  app.click('measureStart');
  for (let step = 1; step <= 25; step++) app.frame(step * 140);
  app.click('measureCancel');
  assert.equal(app.element('measureValue').textContent, '—');
  assert.equal(app.element('saveReference').disabled, true);
  assert.equal(app.element('measureStart').disabled, false);
  assert.equal(app.storage.noise_referenceRows, undefined);
  app.click('stop');
});

test('stopping monitoring midway through measurement safely resets measurement controls', async () => {
  const app = simulator();
  await app.click('start');
  app.click('measureStart');
  app.frame(1000);
  app.click('stop');
  assert.equal(app.element('measureCancel').disabled, true);
  assert.equal(app.element('measureStart').disabled, true);
  assert.equal(app.element('saveReference').disabled, true);
  assert.equal(app.streams, app.stops);
  await app.click('start');
  assert.equal(app.element('measureStart').disabled, false);
  app.click('stop');
});

test('invalid NIOSH value does not create a saved reference', async () => {
  const app = simulator();
  await app.click('start');
  app.click('measureStart');
  for (let step = 1; step <= 145; step++) app.frame(step * 140);
  app.element('nioshValue').value = '200';
  app.click('saveReference');
  assert.equal(app.storage.noise_referenceRows, undefined);
  assert.match(app.element('measureStatus').textContent, /valide/);
  app.click('stop');
});

test('stored reference rows can be erased without changing the alarm settings', async () => {
  const app = simulator();
  await app.click('start');
  app.element('threshold').value = '63';
  app.click('measureStart');
  for (let step = 1; step <= 145; step++) app.frame(step * 140);
  app.element('nioshValue').value = '66.5';
  app.click('saveReference');
  assert.equal(JSON.parse(app.storage.noise_referenceRows).length, 1);
  app.click('clearReferences');
  assert.equal(JSON.parse(app.storage.noise_referenceRows).length, 0);
  assert.equal(app.element('threshold').value, '63');
  app.click('stop');
});


test('saved paired readings can be copied with one tap', async () => {
  const app = simulator({ rms: 0.4 });
  await app.click('start');
  app.click('measureStart');
  for (let step = 1; step <= 145; step++) app.frame(step * 140);
  app.element('nioshValue').value = '79';
  app.click('saveReference');
  assert.equal(app.element('copyReferences').disabled, false);
  app.click('copyReferences');
  await Promise.resolve();
  assert.match(app.copiedText, /NIOSH 79\.0 dB\(A\)/);
  assert.match(app.copiedText, /NOISE -7\.96 dBFS/);
  app.click('clearReferences');
  assert.equal(app.element('copyReferences').disabled, true);
  app.click('stop');
});

test('uncalibrated display is relative dBFS and old estimate preference is preserved without invented SPL',async()=>{
 const app=simulator({rms:10**(-37.5/20)});assert.equal(app.element('estimatedPanel').hidden,false);
 await app.click('start');for(let i=1;i<=70;i++)app.frame(i*140);
 assert.equal(app.element('level').textContent,-37.5);assert.equal(app.element('levelUnit').textContent,'dBFS');
 assert.match(app.element('estimatedNote').textContent,/Étalonnage NIOSH valide nécessaire/);
 assert.equal(app.element('thresholdOut').textContent,'-33.75 dBFS');
 app.element('showEstimatedDb').checked=false;app.element('showEstimatedDb').listeners.change();
 assert.equal(app.storage.noise_showEstimatedDb,'false');assert.equal(app.element('estimatedPanel').hidden,true);
 assert.equal(app.element('threshold').value,'55');app.click('stop');assert.equal(app.element('level').textContent,'—');
});

test('saved choice to hide dB(A) estimate restores when app starts', () => {
  const app = simulator({ showEstimatedDb: false });
  assert.equal(app.element('showEstimatedDb').checked, false);
  assert.equal(app.element('estimatedPanel').hidden, true);
  assert.equal(app.element('threshold').value, '55');
});

test('uncalibrated A level remains dBFS(A) and raw threshold line is not drawn',async()=>{
 const app=simulator({worklet:true});await app.click('start');await Promise.resolve();await Promise.resolve();
 app.emitWeighted({type:'level',dbfsA:-35});assert.equal(app.element('level').textContent,-35);
 assert.equal(app.element('levelUnit').textContent,'dBFS(A)');assert.equal(app.element('thresholdOut').textContent,'-33.75 dBFS');
 assert.equal(app.element('marker').style.display,'none');assert.match(app.element('alarmBasis').textContent,/Alerte numérique brute/);
 app.click('stop');
});

test('AudioWorklet A motor starts in parallel without changing the alarm threshold', async () => {
  const app = simulator({ worklet: true });
  await app.click('start');
  await Promise.resolve(); await Promise.resolve();
  assert.ok(app.weightNode, 'V5 secondary engine should be connected');
  assert.match(app.workletModuleUrl, /a-weighting-worklet/);
  app.emitWeighted({ type: 'level', dbfsA: -33.5 });
  assert.equal(app.element('weightedLevel').textContent, '-33.5');
  assert.equal(app.element('weightedEstimate').textContent, '—');
  assert.equal(app.element('threshold').value, '55');
  app.click('stop');
  assert.equal(app.streams, app.stops);
  assert.equal(app.element('weightedLevel').textContent, '—');
});

async function weightedPair(app,weighted,niosh,raw=-20){
  app.emitWeighted({type:'level',dbfsA:weighted});
  app.click('measureStart');
  const begin=app.weightNode.messages.filter(m=>m.type==='beginMeasurement').at(-1);
  assert.ok(begin);
  for(let step=1;step<=143;step++)app.frame(app.time+140);
  // No wall-clock completion and no pending reference can be saved before 20s actual audio.
  assert.equal(app.element('measureCancel').disabled,false);
  assert.equal(app.element('saveReference').disabled,true);
  app.element('nioshValue').value=String(niosh);app.click('saveReference');
  app.emitWeighted({type:'measurement',id:begin.id-1,dbfsA:weighted,rawDbfs:raw,seconds:20});
  assert.equal(app.element('saveReference').disabled,true);
  app.emitWeighted({type:'measurement',id:begin.id,dbfsA:weighted,rawDbfs:raw,seconds:20});
  assert.equal(app.element('saveReference').disabled,false);
  app.element('nioshValue').value=String(niosh);app.click('saveReference');
  const row=JSON.parse(app.storage.noise_referenceRows).at(-1);
  assert.equal(row.weightedDbfsA,weighted);
  assert.equal(row.rawDbfs,raw);
  assert.equal(row.method,'continuous-a-v6');
  assert.equal(row.noise,73.3,'raw-energy index from the SAME worklet window, not sparse analyser');
  return begin;
}
test('three synchronised A-weighted NIOSH pairs with adequate span/dispersion unlock estimation', async () => {
  const app=simulator({worklet:true,rms:0.12});await app.click('start');await Promise.resolve();await Promise.resolve();
  for(let i=0;i<3;i++)await weightedPair(app,-42+i*8,54+i*8);
  app.emitWeighted({type:'level',dbfsA:-30});assert.equal(Number(app.element('weightedEstimate').textContent),66);
  assert.equal(app.element('levelUnit').textContent,'dB(A)');assert.equal(app.element('level').textContent,66);
  assert.match(app.element('weightedCalibration').textContent,/3\/3/);
  app.emitWeighted({type:'level',dbfsA:-15});assert.equal(app.element('weightedEstimate').textContent,'—','no extrapolation outside calibration');assert.equal(app.element('levelUnit').textContent,'dBFS(A)');
  assert.equal(app.element('threshold').value,'55');app.click('stop');
});
test('three identical levels and inconsistent offsets are rejected',async()=>{
  for(const rows of [[[-40,55],[-39,56],[-38,57]],[[-45,50],[-35,64],[-25,78]]]){
    const app=simulator({worklet:true});await app.click('start');await Promise.resolve();await Promise.resolve();
    for(const [w,n] of rows)await weightedPair(app,w,n);
    app.emitWeighted({type:'level',dbfsA:-39});assert.equal(app.element('weightedEstimate').textContent,'—');assert.match(app.element('weightedCalibration').textContent,/15 dB|Dispersion/);app.click('stop');
  }
});
test('known active microphone processing prevents acoustic estimate and status exposes it',async()=>{
  const app=simulator({worklet:true,settings:{autoGainControl:true,noiseSuppression:false}});await app.click('start');await Promise.resolve();await Promise.resolve();
  for(let i=0;i<3;i++)await weightedPair(app,-42+i*8,54+i*8);
  app.emitWeighted({type:'level',dbfsA:-30});assert.equal(app.element('weightedEstimate').textContent,'—');assert.match(app.element('micProcessing').textContent,/Gain automatique : actif/);assert.match(app.element('micProcessing').textContent,/Réduction du bruit : désactivé/);assert.match(app.element('micProcessing').textContent,/Annulation d’écho : non communiqué/);app.click('stop');
});
test('clock gaps cancel analyser references; weighted references cancel on actual audio interruption and reject stale pairs',async()=>{
 for(const worklet of [false,true]){
   const app=simulator({worklet});await app.click('start');await Promise.resolve();await Promise.resolve();
   if(worklet)app.emitWeighted({type:'level',dbfsA:-30});app.click('measureStart');for(let i=0;i<20;i++)app.frame(app.time+140);
   const id=worklet?app.weightNode.messages.filter(m=>m.type==='beginMeasurement').at(-1).id:null;
   app.frame(app.time+1000);if(worklet){assert.equal(app.element('measureCancel').disabled,false,'a UI pause alone does not interrupt the AudioWorklet');app.audioContext.setState('suspended')}assert.equal(app.element('saveReference').disabled,true);assert.match(app.element('measureStatus').textContent,/interrompue/);
   if(worklet)app.emitWeighted({type:'measurement',id,dbfsA:-30,rawDbfs:-25,seconds:20});
   assert.equal(app.element('saveReference').disabled,true);assert.equal(app.storage.noise_referenceRows,undefined);app.click('stop');
 }
});
test('alarm requires observed continuous loudness and is protected from its own test beep',async()=>{
 const app=simulator({rms:.4});await app.click('start');app.element('threshold').value='10';app.element('delay').value='2';
 for(let i=0;i<8;i++)app.frame(app.time+140);
 app.frame(app.time+5000);assert.equal(app.element('count').textContent,'0');
 for(let i=0;i<8;i++)app.frame(app.time+140);
 assert.equal(app.element('count').textContent,'0','gap must restart delay');
 await app.click('test');app.click('measureStart');assert.equal(app.element('measureCancel').disabled,true);assert.match(app.element('measureStatus').textContent,/bip/);
 for(let i=0;i<25;i++)app.frame(app.time+140);
 assert.equal(app.element('count').textContent,'0','test beep + guard is not counted as alarm');
 for(let i=0;i<15;i++)app.frame(app.time+140);
 assert.equal(Number(app.element('count').textContent),1,'persistent real noise still alerts after delay');
 for(let i=0;i<25;i++)app.frame(app.time+140);
 assert.equal(Number(app.element('count').textContent),1,'cooldown suppresses repeats');app.click('stop');
});
test('unavailable AudioWorklet does not interrupt the original microphone detection', async () => {
  const app = simulator({ worklet: true, failWorklet: true });
  await app.click('start');
  await Promise.resolve(); await Promise.resolve(); await Promise.resolve();
  assert.equal(app.element('micLabel').textContent, '● Micro actif');
  assert.match(app.element('weightedStatus').textContent, /Ancien moteur conservé/);
  for (let step = 1; step <= 30; step++) app.frame(step * 140);
  assert.notEqual(app.element('level').textContent, '—');
  app.click('stop');
  assert.equal(app.streams, app.stops);
});

test('A motor processor crash disconnects only the experimental engine', async () => {
  const app = simulator({ worklet: true });
  await app.click('start');
  await Promise.resolve(); await Promise.resolve();
  assert.ok(app.weightNode.onprocessorerror);
  app.weightNode.onprocessorerror();
  assert.match(app.element('weightedStatus').textContent, /ancien moteur conservé/i);
  assert.equal(app.element('micLabel').textContent, '● Micro actif');
  app.click('stop');
  assert.equal(app.streams, app.stops);
});

test('short loud speech bursts cannot produce an alert, sustained chatter can',async()=>{
 const app=simulator({rms:.001});await app.click('start');app.element('threshold').value='55';app.element('delay').value='4';
 for(let cycle=0;cycle<6;cycle++){
   app.syntheticRms=.12;for(let i=0;i<8;i++)app.frame(app.time+140);
   app.syntheticRms=.001;for(let i=0;i<12;i++)app.frame(app.time+140);
 }
 assert.equal(Number(app.element('count').textContent),0);
 app.syntheticRms=.12;for(let i=0;i<40;i++)app.frame(app.time+140);
 assert.equal(Number(app.element('count').textContent),1);app.click('stop');
});

test('a microphone processing change invalidates live calibrated estimates and ongoing references',async()=>{
 const settings={autoGainControl:false,noiseSuppression:false,echoCancellation:false};
 const app=simulator({worklet:true,settings});await app.click('start');await Promise.resolve();await Promise.resolve();
 for(let i=0;i<3;i++)await weightedPair(app,-42+i*8,54+i*8);
 app.emitWeighted({type:'level',dbfsA:-30});assert.equal(Number(app.element('weightedEstimate').textContent),66);
 app.click('measureStart');settings.autoGainControl=true;
 for(let i=0;i<10;i++)app.frame(app.time+140);
 app.emitWeighted({type:'level',dbfsA:-30});
 assert.equal(app.element('weightedEstimate').textContent,'—');assert.match(app.element('micProcessing').textContent,/Gain automatique : actif/);assert.equal(app.element('saveReference').disabled,true);assert.match(app.element('measureStatus').textContent,/interrompue/);
 app.click('stop');
});


test('decibel threshold changes invert the historical mapping exactly and preserve reload preferences',()=>{
 const app=simulator({storage:{noise_scale:'rms75',noise_threshold:'55',noise_volume:'60'}});
 assert.equal(app.element('thresholdDb').value,'-33.75');
 app.element('thresholdDb').value='-45';app.element('thresholdDb').listeners.input();
 assert.equal(Number(app.storage.noise_threshold),40);assert.equal(app.element('thresholdOut').textContent,'-45 dBFS');
 const restored=simulator({storage:app.storage});assert.equal(restored.element('thresholdDb').value,'-45');assert.equal(Number(restored.element('volume').value),60);
});

test('calibrated A threshold requires explicit action, drives alarm, and falls back without erasing raw or A setting',async()=>{
 const app=simulator({worklet:true,rms:.001});await app.click('start');await Promise.resolve();await Promise.resolve();
 for(let i=0;i<3;i++)await weightedPair(app,-42+i*8,54+i*8);
 app.emitWeighted({type:'level',dbfsA:-30});assert.equal(app.element('thresholdOut').textContent,'-33.75 dBFS');
 app.click('capture');assert.equal(app.element('thresholdOut').textContent,'66 dB(A)');assert.equal(app.element('threshold').value,'55');
 const stored=app.storage.noise_thresholdA_v61;assert.equal(JSON.parse(stored).db,66);
 app.element('delay').value='2';for(let i=0;i<20;i++){app.emitWeighted({type:'level',dbfsA:-27});app.frame(app.time+140)}
 assert.equal(app.element('count').textContent,1);
 app.frame(app.time+500);assert.equal(app.element('thresholdOut').textContent,'-33.75 dBFS');assert.equal(app.storage.noise_thresholdA_v61,stored);
 app.element('thresholdDb').value='-45';app.element('thresholdDb').listeners.input();assert.equal(app.storage.noise_thresholdA_v61,stored);assert.equal(Number(app.storage.noise_threshold),40);
 app.click('stop');const restored=simulator({worklet:true,rms:.001,storage:app.storage});await restored.click('start');await Promise.resolve();await Promise.resolve();restored.emitWeighted({type:'level',dbfsA:-30});assert.equal(restored.element('thresholdOut').textContent,'66 dB(A)');
 restored.click('useRawThreshold');assert.equal(restored.element('thresholdOut').textContent,'-45 dBFS');assert.equal(restored.storage.noise_thresholdA_v61,'null');restored.click('stop');
});

test('weighted alarm uses observed windows, rejects discontinuity, and resets history on change of unit',async()=>{
 const app=simulator({worklet:true,rms:.001});await app.click('start');await Promise.resolve();await Promise.resolve();
 for(let i=0;i<3;i++)await weightedPair(app,-42+i*8,54+i*8);
 app.emitWeighted({type:'level',dbfsA:-30});app.click('capture');app.element('delay').value='2';
 for(let i=0;i<7;i++){app.emitWeighted({type:'level',dbfsA:-27});app.frame(app.time+140)}
 app.frame(app.time+700);app.emitWeighted({type:'level',dbfsA:-27});app.frame(app.time+140);assert.equal(Number(app.element('count').textContent),0);
 app.emitWeighted({type:'level',dbfsA:-20});assert.equal(app.element('levelUnit').textContent,'dBFS(A)');assert.equal(app.element('low').textContent,'—');assert.equal(app.element('marker').style.display,'');
 app.click('stop');
});
