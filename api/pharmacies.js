/**
 * Vercel Serverless Function: 국립중앙의료원 전국 약국 정보 조회 프록시
 * GET /api/pharmacies?sido=세종특별자치시&sigungu=&q=&lat=&lng=&numOfRows=50
 */
import {
  formatHhmm,
  getKstNow,
  haversineKm,
  hhmmToMinutes,
  normalizeServiceKey,
  parseXmlHeader,
  parseXmlItems,
  setCorsHeaders,
} from './_utils.js';

const BASE_URL =
  'https://apis.data.go.kr/B552657/ErmctInsttInfoInqireService/getParmacyListInfoInqire';

function extractDong(addr, fallbackSido = '') {
  const m = String(addr || '').match(/([가-힣0-9]+(동|읍|면))/);
  if (m) return m[1];
  return fallbackSido ? fallbackSido.replace(/특별자치시|특별자치도|특별시|광역시/g, '') : '지역 정보 없음';
}

function buildWeeklySchedule(item) {
  const labels = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일', '공휴일'];
  const weekly = [];
  for (let i = 1; i <= 8; i++) {
    const start = formatHhmm(item[`dutyTime${i}s`]);
    const end = formatHhmm(item[`dutyTime${i}c`]);
    weekly.push([labels[i - 1], start && end ? `${start} ~ ${end}` : '정보 없음 / 휴무']);
  }
  return weekly;
}

function normalizePharmacy(item, index, userLat, userLng, kst, fallbackSido = '') {
  const sKey = `dutyTime${kst.dayNum}s`;
  const cKey = `dutyTime${kst.dayNum}c`;
  const startRaw = item[sKey];
  const endRaw = item[cKey];
  const startStr = formatHhmm(startRaw);
  const endStr = formatHhmm(endRaw);
  const startMin = hhmmToMinutes(startRaw);
  const endMin = hhmmToMinutes(endRaw);

  let isOpenNow = false;
  if (startMin !== null && endMin !== null) {
    if (endMin < startMin) {
      // 자정을 넘겨 영업하는 심야약국
      isOpenNow = kst.minutes >= startMin || kst.minutes <= endMin;
    } else {
      isOpenNow = kst.minutes >= startMin && kst.minutes <= endMin;
    }
  }

  // 야간(~22시+), 심야(23시+·자정 넘김), 공휴일 운영시간 여부 계산
  const holidayStart = formatHhmm(item.dutyTime8s);
  const holidayEnd = formatHhmm(item.dutyTime8c);
  const hasHolidayHours = Boolean(holidayStart && holidayEnd);
  const holidayHours = hasHolidayHours ? `${holidayStart} ~ ${holidayEnd}` : null;
  const isLateNight = endMin !== null && (endMin >= 23 * 60 || endMin < startMin);
  const isNight = endMin !== null && (endMin >= 22 * 60 || endMin < startMin);
  const isLateHoliday = hasHolidayHours || isLateNight;

  let status = 'closed';
  let statusText = '영업종료';
  if (isOpenNow && isLateNight) {
    status = 'late';
    statusText = '심야·휴일';
  } else if (isOpenNow && isNight) {
    status = 'night';
    statusText = '야간운영';
  } else if (isOpenNow) {
    status = 'open';
    statusText = '영업중';
  } else if (startStr && endStr) {
    status = 'closed';
    statusText = '영업종료';
  } else {
    status = 'closed';
    statusText = '휴무·확인필요';
  }

  const lat = item.wgs84Lat ? Number(item.wgs84Lat) : null;
  const lng = item.wgs84Lon ? Number(item.wgs84Lon) : null;
  const distanceKm =
    userLat !== null && userLng !== null && lat !== null && lng !== null
      ? haversineKm(userLat, userLng, lat, lng)
      : null;

  const tags = [];
  if (isLateNight) tags.push('심야 운영');
  else if (isNight) tags.push('야간 운영');
  if (hasHolidayHours) tags.push('공휴일 운영');
  if (item.dutyEtc) tags.push('비고 안내');
  if (tags.length === 0) tags.push('일반 약국');

  return {
    id: item.hpid || `api_p_${index}`,
    name: item.dutyName || '이름 미기재 약국',
    dong: extractDong(item.dutyAddr, fallbackSido),
    address: item.dutyAddr || '주소 정보 없음',
    phone: item.dutyTel1 || '',
    lat,
    lng,
    distanceKm,
    status,
    statusText,
    todayHours: startStr && endStr ? `오늘 ${startStr} ~ ${endStr}` : '오늘 운영시간 정보 없음',
    isOpenNow,
    isNight,
    isLateNight,
    hasHolidayHours,
    holidayHours,
    isLateHoliday,
    tags,
    note: item.dutyEtc || '실제 운영 여부 및 상비약 재고는 방문 전 전화로 확인해 주세요.',
    weekly: buildWeeklySchedule(item),
  };
}

export default async function handler(req, res) {
  setCorsHeaders(res);
  res.setHeader('Cache-Control', 's-maxage=300, stale-while-revalidate=600');

  if (req.method === 'OPTIONS') {
    return res.status(200).end();
  }

  const encodedKey = normalizeServiceKey(process.env.DATA_GO_KR_SERVICE_KEY);
  if (!encodedKey) {
    return res.status(200).json({
      ok: false,
      source: 'fallback',
      reason: 'MISSING_API_KEY',
      message: 'DATA_GO_KR_SERVICE_KEY 환경변수가 설정되지 않아 데모 데이터로 표시합니다.',
      pageNo: 1,
      numOfRows: 60,
      totalCount: 0,
      hasMore: false,
      items: [],
    });
  }

  const sido = String(req.query.sido || process.env.DEFAULT_SIDO || '세종특별자치시').trim();
  const rawSigungu = String(req.query.sigungu ?? req.query.q1 ?? '').trim();
  const sigungu = rawSigungu === '전체' ? '' : rawSigungu;
  const qName = String(req.query.q || '').trim();
  const numOfRows = Math.min(Number(req.query.numOfRows || 60) || 60, 100);
  const pageNo = Math.max(Number(req.query.pageNo || 1) || 1, 1);

  const userLat = req.query.lat !== undefined && req.query.lat !== '' ? Number(req.query.lat) : null;
  const userLng = req.query.lng !== undefined && req.query.lng !== '' ? Number(req.query.lng) : null;

  const SIDO_FALLBACK_MAP = {
    강원특별자치도: ['강원도'],
    강원도: ['강원특별자치도'],
    전북특별자치도: ['전라북도'],
    전라북도: ['전북특별자치도'],
  };

  async function fetchBySido(targetSido) {
    const params = new URLSearchParams();
    params.set('Q0', targetSido);
    if (sigungu) params.set('Q1', sigungu);
    if (qName) params.set('QN', qName);
    params.set('pageNo', String(pageNo));
    params.set('numOfRows', String(numOfRows));

    // 인증키는 이중 인코딩 방지를 위해 정규화된 문자열을 직접 결합
    const targetUrl = `${BASE_URL}?serviceKey=${encodedKey}&${params.toString()}`;
    const response = await fetch(targetUrl, {
      headers: { Accept: 'application/xml, application/json;q=0.9' },
      signal: AbortSignal.timeout(9000),
    });

    const rawText = await response.text();
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const trimmed = rawText.trim();
    if (trimmed.startsWith('{')) {
      const json = JSON.parse(trimmed);
      const resultCode = String(json?.response?.header?.resultCode ?? '');
      if (resultCode && resultCode !== '00') {
        throw new Error(json?.response?.header?.resultMsg || `API 코드 ${resultCode}`);
      }
      const raw = json?.response?.body?.items?.item;
      const rawItems = Array.isArray(raw) ? raw : raw ? [raw] : [];
      const totalCount = Number(json?.response?.body?.totalCount ?? rawItems.length) || 0;
      return { rawItems, totalCount };
    }

    const header = parseXmlHeader(rawText);
    if (header.returnAuthMsg) {
      throw new Error(header.returnAuthMsg);
    }
    if (header.resultCode && header.resultCode !== '00') {
      throw new Error(header.resultMsg || `XML 오류 코드 ${header.resultCode}`);
    }
    const rawItems = parseXmlItems(rawText);
    const tcMatch = rawText.match(/<totalCount>([\s\S]*?)<\/totalCount>/i);
    const totalCount = tcMatch ? Number(tcMatch[1].trim()) || 0 : rawItems.length;
    return { rawItems, totalCount };
  }

  try {
    let usedSido = sido;
    let { rawItems, totalCount } = await fetchBySido(sido);

    // 강원특별자치도/강원도, 전북특별자치도/전라북도 명칭 차이로 0건일 때 구/신 명칭으로 자동 재조회
    if (rawItems.length === 0 && SIDO_FALLBACK_MAP[sido]) {
      for (const altSido of SIDO_FALLBACK_MAP[sido]) {
        const retry = await fetchBySido(altSido);
        if (retry.rawItems.length > 0) {
          usedSido = altSido;
          rawItems = retry.rawItems;
          totalCount = retry.totalCount;
          break;
        }
      }
    }

    const kst = getKstNow();
    const items = rawItems.map((it, idx) => normalizePharmacy(it, idx, userLat, userLng, kst, usedSido));
    const hasMore = pageNo * numOfRows < totalCount;

    return res.status(200).json({
      ok: true,
      source: 'live',
      sido: usedSido,
      requestedSido: sido,
      sigungu,
      pageNo,
      numOfRows,
      totalCount,
      hasMore,
      count: items.length,
      items,
    });
  } catch (err) {
    return res.status(200).json({
      ok: false,
      source: 'fallback',
      reason: 'UPSTREAM_ERROR',
      message: `국립중앙의료원 API 호출 실패(${err?.message || '알 수 없는 오류'}). 데모 데이터로 표시합니다.`,
      pageNo,
      numOfRows,
      totalCount: 0,
      hasMore: false,
      items: [],
    });
  }
}
