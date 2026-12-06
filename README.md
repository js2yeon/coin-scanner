# 코인검색기 (coin-scanner)

Gate.io USDT 무기한 선물 시세를 훑어 10가지 전략 + 수급 스크리너의 조건 충족 종목을 보여 주는 정적 웹 앱입니다.

- `index.html` — 화면
- `scanner-engine.js` — 스캔 엔진 (BB40 · 떡상이 · 이평 롱 · 이평 숏 · 공구리직각선 · 단테세력선(파란점선) · 과열숏 R1 · 일목 눌림 숏 · 설거지 숏(15m 60선) · 급등 TOP5 초단타 숏 · 수급 급증)
- `manifest.json` / `sw.js` — 홈 화면 설치(PWA)용, scope `/coin-scanner/`

데이터는 [Gate.io 공개 시세 API](https://api.gateio.ws/api/v4/futures/usdt/tickers)만 사용하며, 별도 서버나 키가 필요하지 않습니다.

## 배포

GitHub Pages가 `gh-pages` 브랜치에서 게시됩니다(`https://js2yeon.github.io/coin-scanner/`).
수정은 `main`에 커밋한 뒤 아래처럼 게시 브랜치로 밀어 주세요.

```sh
git push origin main
git push origin main:gh-pages
```
