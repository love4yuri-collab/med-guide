/**
 * Vercel Serverless Function: 식약처 DUR 품목정보 (선택 연동) 프록시
 * GET /api/dur?q=타이레놀&type=usjnt
 * - type: usjnt(병용금기), odsn(노인주의), age(특정연령대 금기)
 * - 미승인/실패 시 우아한 fallback 응답을 반환합니다.
 */
import {
  normalizeServiceKey,
  parseXmlHeader,
  parseXmlItems,
  setCorsHeaders,
  stripHtml,
} from './_utils.js';

const BASE = 'https://apis.data.go.kr/1471000/DURPrdlstInfoService03';
const ENDPOINT_MAP = {
  usjnt: `${BASE}/getUsjntTabooInfoList03`,
  odsn: `${BASE}/getOdsnAtentInfoList03`,
  age: `${BASE}/getSpcifyAgrdeTabooInfoList03`,
};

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
      message: 'DUR API는 선택 연동입니다. 환경변수 미설정 시 내장 성분 중복 규칙을 사용합니다.',
      items: [],
    });
  }

  const q = String(req.query.q || '').trim();
  const type = ENDPOINT_MAP[req.query.type] ? req.query.type : 'usjnt';
  const numOfRows = Math.min(Number(req.query.numOfRows || 10) || 10, 30);

  const params = new URLSearchParams();
  params.set('type', 'json');
  params.set('pageNo', '1');
  params.set('numOfRows', String(numOfRows));
  if (q) params.set('itemName', q);

  const targetUrl = `${ENDPOINT_MAP[type]}?serviceKey=${encodedKey}&${params.toString()}`;

  try {
    const response = await fetch(targetUrl, {
      headers: { Accept: 'application/json, application/xml;q=0.9' },
      signal: AbortSignal.timeout(8000),
    });
    const rawText = await response.text();
    if (!response.ok) throw new Error(`HTTP ${response.status}`);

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

    const items = rawItems.map((it) => ({
      itemName: stripHtml(it.ITEM_NAME || it.itemName || ''),
      mixtureItemName: stripHtml(it.MIXTURE_ITEM_NAME || ''),
      ingrName: stripHtml(it.INGR_KOR_NAME || it.INGR_NAME || ''),
      mixtureIngrName: stripHtml(it.MIXTURE_INGR_KOR_NAME || ''),
      typeName: stripHtml(it.TYPE_NAME || type),
      prohibitContent: stripHtml(it.PROHBT_CONTENT || ''),
    }));

    return res.status(200).json({
      ok: true,
      source: 'live',
      type,
      count: items.length,
      items,
    });
  } catch (err) {
    return res.status(200).json({
      ok: false,
      source: 'fallback',
      reason: 'UPSTREAM_ERROR',
      message: `식약처 DUR API 선택 연동 실패(${err?.message || '미승인 또는 오류'}). 내장 경고 규칙을 사용합니다.`,
      items: [],
    });
  }
}
