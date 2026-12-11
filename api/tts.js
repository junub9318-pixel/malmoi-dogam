'use strict';

/**
 * GET /api/tts?text=가방[&rate=0.7]
 *
 * 앱의 음성 안내를 기기 기본 기계음(speechSynthesis) 대신 자연스러운 한국어 신경망 음성으로 읽어 준다.
 *  - 1순위: Microsoft Edge 신경망 음성(ko-KR-SunHiNeural) — 별도 키·과금 없이 동작
 *  - 2순위: Google 번역 음성 — Edge 쪽이 막히거나 늦으면 자동으로 넘어간다
 * 응답은 iOS Safari가 바로 재생하는 audio/mpeg(MP3)이고, 같은 문장은 변하지 않으므로 길게 캐시한다.
 *
 * rate: 앱이 정한 속도(0.78 = 78%, 1.0 = 100%, 1.05 = 105%)를 받아 SSML 말 속도로 바꾼다.
 *       값을 주지 않으면 보통 속도(+0%)다. 앱은 자모 0.78, 음절 0.85, 낱말 0.88, 안내·문장 0.92를 쓴다.
 *       (0.6~0.85는 ko-KR-SunHiNeural에서 답답할 만큼 느렸고, 0.9~1.05는 조금 빨라 그 사이로 맞췄다.)
 */

const VOICE = 'ko-KR-SunHiNeural';
const MAX_CHARS = 400;
const EDGE_TIMEOUT_MS = 6500;
const CACHE_SECONDS = 31536000; // 1년: text+rate가 같으면 소리도 같다

function cleanText(raw) {
  if (typeof raw !== 'string') return '';
  let t = raw.replace(/\s+/g, ' ').trim();
  // 자모(ㄱ, ㅏ)는 그대로 두고, 이모지·장식 문자만 걷어 낸다
  t = t.replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, '');
  t = t.replace(/\s+/g, ' ').trim();
  return t.slice(0, MAX_CHARS);
}

function xmlEscape(s) {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

/* 자모는 이름과 소리를 쉼표로 끊어 읽는다(예: '미음, 므').
   Edge 신경망 음성은 쉼표만으로는 두 낱말이 붙어 들릴 때가 있어 그 자리에 짧은 쉼을 넣는다.
   (xmlEscape 뒤에 넣어야 <break> 가 글자가 아니라 SSML 쉼으로 처리된다.) */
const BREAK_MS = 300;
function ssmlText(text) {
  return xmlEscape(text).replace(/\s*[,，]\s*/g, ' <break time="' + BREAK_MS + 'ms"/> ');
}

/* 0.78 → -22%, 1 → +0%, 1.05 → +5% (너무 느리거나 빠른 값은 잘라 낸다) */
function rateToPercent(raw) {
  const n = parseFloat(raw);
  if (!isFinite(n) || n <= 0) return '+0%';
  const pct = Math.round((n - 1) * 100);
  const clamped = Math.max(-55, Math.min(30, pct));
  return (clamped >= 0 ? '+' : '') + clamped + '%';
}

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(label + ' timeout')), ms);
    promise.then((v) => { clearTimeout(timer); resolve(v); },
      (e) => { clearTimeout(timer); reject(e); });
  });
}

async function edgeTts(text, rate) {
  const { MsEdgeTTS, OUTPUT_FORMAT } = require('msedge-tts');
  const tts = new MsEdgeTTS();
  let stream = null;
  try {
    await tts.setMetadata(VOICE, OUTPUT_FORMAT.AUDIO_24KHZ_48KBITRATE_MONO_MP3);
    stream = tts.toStream(ssmlText(text), { rate: rate });
    const chunks = [];
    for await (const chunk of stream.audioStream) chunks.push(chunk);
    const audio = Buffer.concat(chunks);
    if (!audio.length) throw new Error('empty audio');
    return audio;
  } finally {
    try { tts.close(); } catch (e) { /* 이미 닫힘 */ }
  }
}

/* Edge가 막힐 때를 위한 2순위: 구글 번역 음성(키·과금 없음, 200자 단위) */
async function googleTts(text) {
  const parts = [];
  let rest = text;
  while (rest.length) {
    let cut = rest.length <= 180 ? rest.length : rest.lastIndexOf(' ', 180);
    if (cut < 60) cut = Math.min(180, rest.length);
    parts.push(rest.slice(0, cut).trim());
    rest = rest.slice(cut).trim();
    if (parts.length > 4) break;
  }
  const out = [];
  for (const part of parts) {
    if (!part) continue;
    const url = 'https://translate.google.com/translate_tts?ie=UTF-8&client=tw-ob&tl=ko&q=' +
      encodeURIComponent(part);
    const r = await fetch(url, {
      headers: {
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 ' +
          '(KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36',
        'Accept': '*/*'
      }
    });
    if (!r.ok) throw new Error('google http ' + r.status);
    out.push(Buffer.from(await r.arrayBuffer()));
  }
  const audio = Buffer.concat(out);
  if (!audio.length) throw new Error('empty audio');
  return audio;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.status(405).json({ ok: false, error: 'method_not_allowed' });
    return;
  }

  const url = new URL(req.url, 'http://localhost');
  const text = cleanText(url.searchParams.get('text'));
  const rate = rateToPercent(url.searchParams.get('rate'));

  if (!text) {
    res.status(400).json({ ok: false, error: 'text_required' });
    return;
  }
  // 자모 이름+소리·낱말·문장이 오가는 곳이라, 소리는 같고 길이만 다른 응답을 길게 캐시한다
  res.setHeader('Cache-Control', 'public, max-age=' + CACHE_SECONDS + ', s-maxage=' + CACHE_SECONDS + ', immutable');
  res.setHeader('Content-Type', 'audio/mpeg');

  if (req.method === 'HEAD') {
    res.status(200).end();
    return;
  }

  let audio = null;
  let provider = 'edge';

  try {
    audio = await withTimeout(edgeTts(text, rate), EDGE_TIMEOUT_MS, 'edge');
  } catch (err) {
    console.log('[tts] edge failed: ' + (err && err.message));
  }

  if (!audio) {
    provider = 'google';
    try {
      audio = await googleTts(text);
    } catch (err) {
      console.log('[tts] google failed: ' + (err && err.message));
    }
  }

  if (!audio || !audio.length) {
    res.setHeader('Cache-Control', 'no-store');
    res.status(502).json({ ok: false, error: 'tts_unavailable' });
    return;
  }

  res.setHeader('X-TTS-Provider', provider);
  res.setHeader('Content-Length', String(audio.length));
  res.status(200).end(audio);
};
