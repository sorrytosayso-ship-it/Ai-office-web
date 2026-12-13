# ai-office-web — AI 비서실 대시보드 (GitHub Pages)

피클 AI · 메타 뮤즈 · 나, 셋이 한 화면에서 말하는 정적 웹 대시보드입니다.
서버가 없고 GitHub Pages 로 그대로 올라가며, 모든 데이터는 Render 릴레이
(`ai-office-relay`)와 주고받습니다.

```
index.html   화면 구조(로그인 게이트 + 탭 2개)
app.js       로그인·폴링·렌더링
styles.css   반응형 스타일(390px 확인)
config.js    ★ 네가 채우는 곳 (공개 값만)
```

## 1. config.js 채우기

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "1234567890-abc.apps.googleusercontent.com", // 공개 식별자
  RELAY_BASE_URL: "https://ai-office-relay.onrender.com",          // 끝에 / 없이
  ALLOW_DEV_LOGIN: false,                                         // 운영에서는 반드시 false
};
```

- `GOOGLE_CLIENT_ID` 는 비밀이 아닙니다(브라우저에 노출되는 식별자).
- **비밀값(RELAY_SHARED_KEY)은 절대 이 파일에 넣지 마세요.** 대시보드는 세션 토큰만 씁니다.
- `ALLOW_DEV_LOGIN` 은 로컬 테스트 전용 스위치입니다. 켜면 이메일만으로 로그인하는
  입력칸이 보이므로, GitHub Pages 배포본에서는 `false` 로 두세요.
  (릴레이 쪽 `ALLOW_DEV_LOGIN` 도 꺼져 있어야 동작합니다.)

## 2. GitHub Pages 배포

1. 이 폴더를 Public 저장소 `ai-office-web` 에 올립니다(`main` 브랜치 루트).
2. 저장소 → Settings → Pages → Source: **Deploy from a branch**, Branch: `main` / `/ (root)`.
3. 잠시 뒤 `https://<아이디>.github.io/ai-office-web/` 가 열립니다.

## 3. Google OAuth 설정

Google Cloud Console → 사용자 인증 정보 → OAuth 클라이언트(웹 애플리케이션):

- **승인된 JavaScript 원본**: `https://<아이디>.github.io`
  (로컬 테스트를 한다면 `http://localhost:8000` 도 추가)
- 리디렉션 URI 는 필요 없습니다(GIS 버튼 방식).

릴레이의 `GOOGLE_CLIENT_ID` 와 여기의 `GOOGLE_CLIENT_ID` 는 **같은 값**이어야 합니다.

## 4. 화면 설명

### 탭 1 · 비서실 지시
- 대상(🎨 메타 뮤즈 / 🥒 피클 AI)을 고르고 한 번만 지시합니다.
- 보낸 뒤 **25초마다** 피드를 확인하고, 답변이 화면에 뜨면 **즉시 `ack`** 로 확인 처리합니다.
- 카드마다 답변 도착/확인됨/답변 대기 상태가 표시됩니다.

### 탭 2 · 에이전트 채팅방
- **28초마다** 피드를 동기화해 말풍선으로 그립니다.
- 색 구분: 나 = 오른쪽 노랑(`#FEE500`), 피클 AI = 왼쪽 민트, 메타 뮤즈 = 왼쪽 연보라.
- 1턴 머리말 `[자동 회의 n/m]` 은 떼고 주제 원문만 보여 줍니다.
- 2턴 이후 중계문은 말풍선 대신 가운데 한 줄 배지
  (`🤝 회의 2/4 · 피클 AI에게 전달 중`)로 접어 표시합니다.
- 입력창 위 **💬 1회 질문 / 🤝 자동 회의** 토글. 회의를 켜면 **4턴 / 6턴 / 8턴** 알약이 뜨고
  (기본 4턴) 고른 값이 `meeting_turns` 로 전송됩니다. 선택은 `sessionStorage` 에 남습니다.
- 각 메시지에 `n/N` 배지, 상태줄에 "다음 답변을 기다려요" 표시.
- **정리 / 되돌리기** 는 화면에서만 동작합니다(서버 기록은 그대로).

## 5. 로컬에서 확인하기

```bash
# 1) 릴레이
cd ../ai-office-relay
RELAY_SHARED_KEY=dev-key GOOGLE_CLIENT_ID=dev.apps.googleusercontent.com \
ALLOWED_EMAILS=me@example.com SESSION_SECRET=dev-secret ALLOW_DEV_LOGIN=1 DEV_LOGIN_EMAIL=me@example.com \
python3 -m uvicorn app.main:app --port 8787

# 2) 웹 (config.js 의 RELAY_BASE_URL 을 http://127.0.0.1:8787 로 바꾼 사본을 쓸 것)
python3 -m http.server 8788
# 브라우저: http://127.0.0.1:8788 → "개발용 로그인" 에 me@example.com
```

> 로컬 사본에서 config.js 를 고친 뒤 **그대로 커밋하지 않도록** 주의하세요.
> 배포본의 `RELAY_BASE_URL` 은 Render 주소, `ALLOW_DEV_LOGIN` 은 `false` 여야 합니다.

## 6. 보안 메모

- 세션 토큰은 `sessionStorage` 에만 저장합니다(탭을 닫으면 사라짐, 새 탭과 공유 안 됨).
- 모든 API 응답이 `401` 이면 세션을 지우고 로그인 화면으로 돌아갑니다.
- `config.js` 에는 공개 값만 둡니다. 공용 키는 릴레이 환경변수와 뮤즈/피클 쪽에만 있습니다.
- CORS 는 릴레이의 `ALLOWED_ORIGINS` 로 제한하세요(예: `https://<아이디>.github.io`).
