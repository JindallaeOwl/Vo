# vo

눈 내리는 산골 마을을 걷고 달리고 경트럭으로 다니는 로우폴리 3인칭 탐험 게임. 모델, 텍스처, 모션, 소리를 모두 코드로 만든다.

    npm install
    npm run dev

맵: 골목 마을 → 터널 → 자판기 휴게소 → 서낭당 숲 → 얼어붙은 호수 → 송신탑 언덕. 지형과 마을은 `src/world.ts`, 터널 너머는 `src/beyond.ts`.

- 이동 WASD, 시점 마우스, 달리기 Shift(누르고 있기), 전력 질주 Shift 두 번(두 번째는 누르고 있기), 상호작용/승하차 E, 메뉴 Esc
- 메뉴에서 Backspace: 저장을 지우고 처음부터
- 주소 끝에 `#studio`: 캐릭터와 모션 테스트 화면

`npm run build`는 `dist/index.html` 파일 하나를 만든다.
