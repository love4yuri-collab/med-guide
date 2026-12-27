# 우리동네 약국 안심가이드 (Vercel 배포 패키지)

공공데이터포털(`data.go.kr`) 오픈API와 연동되는 모바일 우선(PWA) 웹 앱 배포 패키지입니다.  
**실제 인증키가 없거나 API 호출이 실패해도 안내 배지와 함께 내장 데모 데이터로 자연스럽게 동작**하도록 설계되어 있습니다.

> ⚠️ **주의:** 본 서비스에서 제공하는 약국·의약품 정보는 참고용이며, 실제 복용 전에는 반드시 의사·약사와 상담하고 방문 전 약국에 전화로 운영 여부 및 재고를 확인하세요.

---

## 폴더 구조

```text
sejong-med-guide-vercel/
├── api/
│   ├── _utils.js        # 인증키 정규화, XML 파서, KST 시간·거리 계산 공통 함수
│   ├── pharmacies.js    # 국립중앙의료원 전국 약국 정보 API 프록시 (s-maxage=300)
│   ├── drugs.js         # 식약처 의약품개요정보(e약은요) API 프록시 (s-maxage=86400)
│   └── dur.js           # 식약처 DUR 품목정보 API 프록시 (선택 연동, s-maxage=86400)
├── public/
│   ├── index.html       # 모바일 웹 앱 프론트엔드 (3개 탭 + GPS + 네이버/카카오맵)
│   ├── manifest.json    # PWA 홈 화면 추가 설정
│   ├── icon.svg         # PWA 기본 아이콘
│   └── icon-maskable.svg# PWA 마스크 가능 아이콘
├── .env.example         # 환경변수 이름 예시 (실제 키는 입력하지 마세요)
├── .gitignore           # .env 등 민감 파일 커밋 방지
├── package.json         # Node.js 18+ ESM 설정 (외부 의존성 0개)
├── vercel.json          # Vercel 헤더·라우팅 설정
└── README.md            # 지금 보고 있는 배포 가이드
```

---

## 주요 기능 요약

- **전국 17개 시·도 지원:** 세종·서울·부산·대구·인천·광주·대전·울산·경기·강원·충북·충남·전북·전남·경북·경남·제주 전체 시·도 선택 가능 (`강원특별자치도`/`강원도`, `전북특별자치도`/`전라북도` 0건 시 자동 재조회 fallback 포함)
- **하단 3개 탭 구성:** `약국 찾기`, `복약 검색`, `복약 체크·주의`
- **GPS 거리 계산 & 정렬:** 브라우저 위치 권한 허용 시 현재 위치 기준 거리 재계산 및 가까운 순 정렬
- **네이버지도·카카오맵 길찾기 검색어:** 전체 주소 대신 **`약국명 + 도로명`**(예: `도담 달빛온누리약국 보듬3로`)을 자동 추출해 검색합니다. 도로명이 추출되지 않으면 `약국명 + 동 이름`, 동 이름도 없으면 `약국명`만으로 안전하게 fallback합니다.
- **복약함 & 중복 경고:** `localStorage` 기반 복약함·시간대 체크리스트 저장 및 성분 중복·DUR 병용 주의 안내

---

## 1단계. 공공데이터포털 API 활용신청 확인

Vercel에 넣을 `DATA_GO_KR_SERVICE_KEY`로 아래 3개 서비스를 각각 **활용신청**해 두세요.

1. **국립중앙의료원_전국 약국 정보 조회 서비스** (필수)
   - `https://www.data.go.kr/data/15000576/openapi.do`
2. **식품의약품안전처_의약품개요정보(e약은요)** (필수)
   - `https://www.data.go.kr/data/15075057/openapi.do`
3. **식품의약품안전처_의약품안전사용서비스(DUR)품목정보** (선택)
   - `https://www.data.go.kr/data/15059486/openapi.do`

> 💡 **참고:** 활용신청 직후에는 인증키가 반영되기까지 **최대 1~2시간** 정도 걸릴 수 있습니다.

---

## 2단계. GitHub 저장소 생성 및 파일 업로드

터미널(Git)을 몰라도 웹 브라우저에서 바로 올릴 수 있습니다.

1. [GitHub](https://github.com)에 로그인하고 우측 상단 **`+` → `New repository`** 클릭
2. **Repository name**에 예: `sejong-med-guide` 입력
3. 보안을 위해 **Public** 또는 **Private** 선택 후 **`Create repository`** 클릭
4. 생성된 화면에서 **`uploading an existing file`** 클릭
5. 압축을 푼 폴더 **안의 파일들(`api`, `public`, `package.json`, `vercel.json`, `README.md`, `.gitignore`, `.env.example`)**을 모두 드래그 앤 드롭
   - **주의:** `.env` 파일이나 인증키가 적힌 메모 파일은 절대 올리지 마세요!
6. 하단 **`Commit changes`** 버튼 클릭

---

## 3단계. Vercel에 Import 및 환경변수 설정

1. [Vercel](https://vercel.com)에 로그인(GitHub 계정으로 계속하기 권장)
2. 대시보드에서 **`Add New…` → `Project`** 클릭
3. 방금 만든 `sejong-med-guide` 저장소 옆의 **`Import`** 클릭
4. **Build and Output Settings**는 기본값 그대로 두면 됩니다 (별도 빌드 명령어 없음, `Output Directory`는 `public` 자동 인식).
5. **`Environment Variables`** 섹션을 펼치고 아래 값을 추가합니다:
   - **Key:** `DATA_GO_KR_SERVICE_KEY`
   - **Value:** 공공데이터포털 마이페이지에서 복사한 **일반 인증키** (Encoding 키, Decoding 키 중 **아무거나 하나** 넣으면 `api/_utils.js`가 자동으로 정규화합니다.)
   - **Environments:** Production, Preview, Development 모두 체크
6. **`Add`**를 누른 뒤 **`Deploy`** 클릭!

배포가 끝나면 `https://프로젝트명.vercel.app` 형태의 나만의 HTTPS 주소가 발급됩니다.  
*(참고: 스마트폰 GPS 위치 정보와 PWA 홈 화면 추가는 HTTPS 주소에서만 정상 동작합니다.)*

---

## 4단계. 배포 동작 확인

브라우저에서 아래 주소를 직접 열어보면 API 연결 상태를 즉시 확인할 수 있습니다.

- 약국 API: `https://내주소.vercel.app/api/pharmacies?sido=세종특별자치시`
- 의약품 API: `https://내주소.vercel.app/api/drugs?q=타이레놀`
- DUR API (선택): `https://내주소.vercel.app/api/dur?q=타이레놀&type=usjnt`

정상 연결 시 응답 JSON에 `"ok": true, "source": "live"`가 표시됩니다.  
환경변수가 없거나 아직 키가 반영되지 않은 상태라면 `"source": "fallback"`이 반환되며, 앱 화면에서는 자동으로 데모 데이터와 안내 배지가 표시됩니다.

---

## 5단계. 스마트폰 홈 화면에 앱처럼 추가 (PWA)

- **아이폰(iOS Safari):** 배포 주소 접속 → 하단 **공유 버튼(□↑)** → **`홈 화면에 추가`** → **`추가`**
- **안드로이드(Chrome):** 배포 주소 접속 → 우측 상단 **점 3개 메뉴(⋮)** → **`홈 화면에 추가`** 또는 **`앱 설치`**

---

## 흔한 오류 체크리스트

| 증상 | 원인 및 해결 방법 |
| --- | --- |
| 상단 배지에 `데모 데이터 Fallback` 표시 | Vercel **Settings → Environment Variables**에 `DATA_GO_KR_SERVICE_KEY`가 정확히 들어갔는지 확인 후 **Deployments → Redeploy** 실행 |
| `SERVICE_KEY_IS_NOT_REGISTERED_ERROR` | 활용신청 직후 아직 동기화 중(1~2시간 대기)이거나, 3개 API 중 해당 API에 대한 개별 활용신청이 누락됨 |
| `HTTP 403` 또는 `LIMITED_NUMBER_OF_SERVICE_REQUESTS_EXCEEDS_ERROR` | 일일 호출 한도 초과(약국 개발계정 1,000건/일). 잠시 후 재시도하거나 공공데이터포털에서 운영계정 트래픽 증설 신청 |
| GPS "내 주변" 버튼이 동작하지 않음 | 스마트폰 브라우저 위치 권한 허용 여부 및 `https://` 주소로 접속했는지 확인 |
| 환경변수를 바꿨는데 반영되지 않음 | Vercel은 환경변수 변경 후 반드시 **Redeploy**를 해야 새 배포에 적용됩니다 |

---

## 로컬에서 테스트하기 (선택)

Node.js 18 이상이 설치되어 있다면 아래 명령어로 로컬 테스트가 가능합니다.

```bash
cp .env.example .env.local
# .env.local 파일에 DATA_GO_KR_SERVICE_KEY 입력
npx vercel dev
```
