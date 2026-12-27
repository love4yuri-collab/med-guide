/**
 * Vercel Serverless Function: 식약처 의약품개요정보(e약은요) 조회 프록시
 * GET /api/drugs?q=타이레놀&numOfRows=20&pageNo=1
 */
import {
  normalizeServiceKey,
  parseXmlHeader,
  parseXmlItems,
  setCorsHeaders,
  stripHtml,
} from './_utils.js';

const BASE_URL =
  'https://apis.data.go.kr/1471000/DrbEasyDrugInfoService/getDrbEasyDrugList';

function inferCategories(name, efficacy) {
  const text = `${name} ${efficacy}`;
  const cats = [];
  if (/해열|진통|두통|치통|생리통/.test(text)) cats.push('해열·진통');
  if (/감기|기침|콧물|인후|몸살|가래/.test(text)) cats.push('감기·기침');
  if (/소화|과식|식체|위부팽만/.test(text)) cats.push('소화제');
  if (/알레르기|비염|두드러기|가려움/.test(text)) cats.push('알레르기');
  if (/속쓰림|제산|위산|역류/.test(text)) cats.push('위장약');
  if (/근육통|관절|요통|염좌/.test(text)) cats.push('근육통');
  return cats.length > 0 ? cats : ['일반의약품'];
}

function inferIngredientsAndFlags(name, text) {
  const combined = `${name} ${text}`;
  const ingredients = [];
  const flags = [];
  if (/아세트아미노펜|타이레놀|게보린|판콜/.test(combined)) {
    ingredients.push('아세트아미노펜');
    flags.push('alcohol');
  }
  if (/이부프로펜|애드빌|덱시부프로펜|나프록센|플루르비프로펜|스트렙실/.test(combined)) {
    if (/플루르비프로펜/.test(combined)) ingredients.push('플루르비프로펜(NSAIDs)');
    else ingredients.push('이부프로펜(NSAIDs)');
    flags.push('alcohol', 'stomach');
  }
  if (/카페인/.test(combined)) {
    ingredients.push('카페인');
    flags.push('caffeine');
  }
  if (/세티리진|클로르페니라민|로라타딘|항히스타민/.test(combined)) {
    if (/세티리진/.test(combined)) ingredients.push('세티리진');
    else ingredients.push('항히스타민제');
    flags.push('alcohol', 'drowsy');
  }
  if (/술|음주/.test(combined) && !flags.includes('alcohol')) flags.push('alcohol');
  if (/졸음|운전/.test(combined) && !flags.includes('drowsy')) flags.push('drowsy');
  if (ingredients.length === 0) ingredients.push('상세 성분은 포장지·약사 확인');
  return { ingredients: [...new Set(ingredients)], flags: [...new Set(flags)] };
}

function normalizeDrug(item, idx) {
  const name = stripHtml(item.itemName || '제품명 없음');
  const maker = stripHtml(item.entpName || '제조사 정보 없음');
  const efficacy = stripHtml(item.efcyQesitm || '효능·효과 정보가 제공되지 않았습니다.');
  const dosage = stripHtml(item.useMethodQesitm || '용법·용량은 의약품 포장을 확인하거나 약사와 상의하세요.');
  const precaution = stripHtml(item.atpnQesitm || item.atpnWarnQesitm || '복용 전 의사·약사와 상의하세요.');
  const interaction = stripHtml(item.intrcQesitm || '다른 약물과 병용 시 전문가와 상담하세요.');
  const storage = stripHtml(item.depositMethodQesitm || '직사광선을 피하고 실온 보관하세요.');

  const { ingredients, flags } = inferIngredientsAndFlags(name, `${precaution} ${interaction}`);

  return {
    id: item.itemSeq || `api_d_${idx}`,
    itemSeq: item.itemSeq || '',
    name,
    maker: `${maker} · 식약처 e약은요`,
    categories: inferCategories(name, efficacy),
    keywords: [name, maker, ...ingredients],
    ingredients,
    flags,
    defaultSlot: flags.includes('drowsy') ? 'bedtime' : 'morning',
    efficacy,
    dosage,
    precaution,
    interaction,
    storage,
  };
}

export default async function handler(req, res) {
  setCorsHeaders(res);
  res.setHeader('Cache-Control', 's-maxage=86400, stale-while-revalidate=3600');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const encodedKey = normalizeServiceKey(process.env.DATA_GO_KR_SERVICE_KEY);
  if (!encodedKey) {
    return res.status(200).json({
      ok: false,
      source: 'fallback',
      reason: 'MISSING_API_KEY',
      message: 'DATA_GO_KR_SERVICE_KEY 환경변수가 설정되지 않아 데모 의약품 데이터를 표시합니다.',
      items: [],
    });
  }

  const q = String(req.query.q || '').trim();
  const numOfRows = Math.min(Number(req.query.numOfRows || 20) || 20, 50);
  const pageNo = Math.max(Number(req.query.pageNo || 1) || 1, 1);

  const params = new URLSearchParams();
  params.set('type', 'json');
  params.set('pageNo', String(pageNo));
  params.set('numOfRows', String(numOfRows));
  if (q) params.set('itemName', q);

  const targetUrl = `${BASE_URL}?serviceKey=${encodedKey}&${params.toString()}`;

  try {
    const response = await fetch(targetUrl, {
      headers: { Accept: 'application/json, application/xml;q=0.9' },
      signal: AbortSignal.timeout(9000),
    });
    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    let rawItems = [];
    const trimmed = rawText.trim();
    if (trimmed.startsWith('{')) {
      const json = JSON.parse(trimmed);
      const resultCode = String(json?.header?.resultCode ?? json?.response?.header?.resultCode ?? '');
      if (resultCode && resultCode !== '00') {
        throw new Error(json?.header?.resultMsg || `API 코드 ${resultCode}`);
      }
      const list = json?.body?.items ?? json?.response?.body?.items?.item;
      rawItems = Array.isArray(list) ? list : list ? [list] : [];
    } else {
      const header = parseXmlHeader(rawText);
      if (header.returnAuthMsg) throw new Error(header.returnAuthMsg);
      if (header.resultCode && header.resultCode !== '00') {
        throw new Error(header.resultMsg || `XML 오류 코드 ${header.resultCode}`);
      }
      rawItems = parseXmlItems(rawText);
    }

    const items = rawItems.map(normalizeDrug);
    return res.status(200).json({
      ok: true,
      source: 'live',
      query: q,
      count: items.length,
      items,
    });
  } catch (err) {
    return res.status(200).json({
      ok: false,
      source: 'fallback',
      reason: 'UPSTREAM_ERROR',
      message: `식약처 e약은요 API 호출 실패(${err?.message || '알 수 없는 오류'}). 데모 데이터로 표시합니다.`,
      items: [],
    });
  }
}
