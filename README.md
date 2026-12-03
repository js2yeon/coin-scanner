# 코인검색기 (coin-scanner)

Gate.io USDT 무기한 선물 시세를 훑어 7가지 전략의 조건 충족 종목을 보여 주는 정적 웹 앱입니다.

- `index.html` — 화면
- `scanner-engine.js` — 7전략 스캔 엔진 (BB40 · 떡상이 · 이평 롱 · 이평 숏 · 공구리직각선 · 단테세력선(파란점선) · 과열숏 R1)
- `manifest.json` / `sw.js` — 홈 화면 설치(PWA)용, scope `/coin-scanner/`

데이터는 [Gate.io 공개 시세 API](https://api.gateio.ws/api/v4/futures/usdt/tickers)만 사용하며, 별도 서버나 키가 필요하지 않습니다.
