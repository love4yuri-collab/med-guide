/**
 * 공공데이터포털(data.go.kr) Vercel Serverless 공통 유틸리티
 * - 외부 npm 패키지 없이 동작 (Zero-dependency)
 */

/**
 * Encoding / Decoding 인증키 모두 안전하게 URL 쿼리용으로 정규화합니다.
 * - Encoding 키(%2B, %2F 등 포함)가 들어오면 이중 인코딩을 방지하기 위해 먼저 디코딩 후 재인코딩합니다.
 * - Decoding 키(+, /, = 포함)가 들어오면 그대로 encodeURIComponent 처리합니다.
 */
export function normalizeServiceKey(rawKey) {
  const trimmed = String(rawKey || '').trim();
  if (!trimmed) return '';
  let decoded = trimmed;
  if (/%[0-9A-Fa-f]{2}/.test(trimmed)) {
    try {
      decoded = decodeURIComponent(trimmed);
    } catch {
      decoded = trimmed;
    }
  }
  return encodeURIComponent(decoded);
}

/**
 * CORS 공통 헤더 설정
 */
export function setCorsHeaders(res) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

/**
 * XML 엔티티 및 CDATA 정리
 */
export function decodeXmlEntities(str) {
  return String(str || '')
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .trim();
}

/**
 * 단순 <item>...</item> XML 배열 파서
 */
export function parseXmlItems(xml) {
  const items = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const obj = {};
    const tagRegex = /<([a-zA-Z0-9_:-]+)>([\s\S]*?)<\/\1>/g;
    let tagMatch;
    while ((tagMatch = tagRegex.exec(block)) !== null) {
      obj[tagMatch[1]] = decodeXmlEntities(tagMatch[2]);
    }
    if (Object.keys(obj).length > 0) {
      items.push(obj);
    }
  }
  return items;
}

/**
 * XML 응답 헤더의 resultCode / resultMsg 추출
 */
export function parseXmlHeader(xml) {
  const codeMatch = xml.match(/<resultCode>([\s\S]*?)<\/resultCode>/i);
  const msgMatch = xml.match(/<resultMsg>([\s\S]*?)<\/resultMsg>/i);
  const errMatch = xml.match(/<returnAuthMsg>([\s\S]*?)<\/returnAuthMsg>/i);
  return {
    resultCode: codeMatch ? decodeXmlEntities(codeMatch[1]) : '',
    resultMsg: msgMatch ? decodeXmlEntities(msgMatch[1]) : '',
    returnAuthMsg: errMatch ? decodeXmlEntities(errMatch[1]) : '',
  };
}

/**
 * HTML 태그 제거 (e약은요 응답 텍스트 정리용)
 */
export function stripHtml(text) {
  return String(text || '')
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/p>/gi, ' ')
    .replace(/<[^>]+>/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * 두 위경도 좌표 간 직선거리 계산 (km)
 */
export function haversineKm(lat1, lng1, lat2, lng2) {
  const toRad = (deg) => (deg * Math.PI) / 180;
  const R = 6371;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) * Math.sin(dLng / 2);
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c * 100) / 100;
}

/**
 * HHMM 문자열을 분 단위로 변환
 */
export function hhmmToMinutes(hhmm) {
  const s = String(hhmm || '').replace(/\D/g, '').padStart(4, '0');
  if (s.length !== 4) return null;
  const h = Number(s.slice(0, 2));
  const m = Number(s.slice(2, 4));
  if (Number.isNaN(h) || Number.isNaN(m)) return null;
  return h * 60 + m;
}

/**
 * HHMM 문자열을 "HH:MM" 포맷으로 변환
 */
export function formatHhmm(hhmm) {
  const s = String(hhmm || '').replace(/\D/g, '');
  if (s.length < 3) return '';
  const p = s.padStart(4, '0');
  return `${p.slice(0, 2)}:${p.slice(2, 4)}`;
}

/**
 * 현재 한국 시간(KST) 기준 요일 인덱스(1=월 ~ 7=일, 8=공휴일) 및 분 반환
 */
export function getKstNow() {
  const now = new Date();
  const kstMs = now.getTime() + 9 * 60 * 60 * 1000;
  const kst = new Date(kstMs);
  const jsDay = kst.getUTCDay(); // 0=일, 1=월 ... 6=토
  const dayNum = jsDay === 0 ? 7 : jsDay;
  const minutes = kst.getUTCHours() * 60 + kst.getUTCMinutes();
  return { dayNum, minutes };
}
