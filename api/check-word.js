'use strict';

/**
 * POST /api/check-word
 * body: { word: '하늘' }
 * 응답: { real: true|false, emoji: '🌤️', meaning: '…', similar: '…', model: 'gemini-…' }
 *
 * 글자 공방에서 아이가 조각으로 만든 낱말이 실제 우리말인지 AI에게 묻는다.
 * 내장 사전(WORDS)에 없는 낱말만 이 엔드포인트로 온다.
 */
const { generate, readBody, oneLine, sendError } = require('./_gemini');

const SCHEMA = {
  type: 'OBJECT',
  properties: {
    real: { type: 'BOOLEAN' },
    emoji: { type: 'STRING' },
    meaning: { type: 'STRING' },
    similar: { type: 'STRING' }
  },
  required: ['real', 'emoji', 'meaning', 'similar']
};

// 한글 음절(가~힣)만, 1~4글자
const HANGUL = /^[가-힣]{1,4}$/;

/* 이모지 하나만 남긴다. 글자·숫자·한글이 섞였거나 너무 길면 기본값. */
function safeEmoji(v) {
  if (typeof v !== 'string') return '📖';
  const s = v.trim();
  if (!s || s.length > 12) return '📖';
  if (/[A-Za-z0-9가-힣ㄱ-ㅎㅏ-ㅣ]/.test(s)) return '📖';
  return s;
}

module.exports = async function handler(req, res) {
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.status(405).json({ error: 'method_not_allowed' });
    return;
  }

  const body = readBody(req);
  const word = typeof body.word === 'string' ? body.word.replace(/\s+/g, '') : '';
  if (!HANGUL.test(word)) {
    res.status(400).json({ error: 'bad_word', message: '한글 1~4글자 낱말만 확인할 수 있어요.' });
    return;
  }

  const prompt = '"' + word + '"가 어린이(5~7세)가 일상에서 쓰는 쉬운 우리말 낱말인지 판별해. ' +
    '명사(사물·동물·자연·음식·사람·장소·놀이)뿐 아니라 인사말·감탄사(안녕, 고마워), ' +
    '기본 동사·형용사의 기본형(가다, 먹다, 웃다, 크다, 좋아)처럼 어린이가 실제로 쓰는 쉬운 낱말이면 real을 true로 해. ' +
    '다만 뜻 없는 글자 조합(갸냣), 혼자 떨어져 나온 조사·어미 조각(은, 를, 도, 고, 서), ' +
    '조사나 어미가 붙어 낱말이 아닌 모양(학교는, 밥을, 예쁜), ' +
    '비속어·욕설·부적절한 말, 실제로는 쓰지 않는 어색한 받침·모음 조합은 real을 false로 해. ' +
    'real이 true면 그 낱말과 딱 맞는 대표 이모지 1개를 emoji에, 어린이가 바로 알아듣는 짧고 가벼운 한 문장 뜻풀이를 meaning에 넣어. ' +
    'meaning은 사전처럼 길거나 어렵게 쓰지 말고, 어린이에게 말해 주듯 다정하게 20자 안팎의 쉬운 한 문장으로 써. ' +
    'emoji에는 이모지 그림 하나만 넣고 한글·영어·숫자는 넣지 마. ' +
    'real이 false면 similar에 자음이나 모음을 하나 더하거나 빼거나 바꿔서 만들 수 있는 가장 비슷한 실제 낱말(어린이가 쓰는 쉬운 말)을 한글 1~3글자로 넣고, 없으면 빈 문자열로 해. ' +
    'real이 true일 때는 similar를 빈 문자열로 해. ' +
    'JSON만 답해: {"real":true 또는 false,"emoji":"🌤️","meaning":"어린이에게 알려 주는 한 문장 뜻풀이","similar":""}';

  const r = await generate({
    parts: [{ text: prompt }],
    schema: SCHEMA,
    timeoutMs: 7000,
    temperature: 0
  });
  if (r.error) {
    sendError(res, r.error);
    return;
  }

  const d = r.data || {};
  const real = d.real === true;
  let similar = oneLine(d.similar, 12).replace(/\s+/g, '');
  if (!HANGUL.test(similar) || similar.length > 3 || similar === word) similar = '';

  res.status(200).json({
    real: real,
    emoji: real ? safeEmoji(d.emoji) : '',
    meaning: real ? oneLine(d.meaning, 70) : '',
    similar: real ? '' : similar,
    model: r.model
  });
};
