# 하찮은 선 변환기

사용자가 이미지를 업로드하면 Node.js 백엔드가 `codex exec --image`를 호출해 Codex의 `imagegen` 스킬로 이미지를 변환하고 결과 이미지를 반환하는 웹서비스입니다.

## 실행

```bash
npm install
npm start
```

기본 포트는 `3000`입니다.

## API

- `GET /api/health`: Codex CLI 버전과 로그인 상태 확인
- `POST /api/transform`: `multipart/form-data`의 `image` 필드로 이미지 업로드

## Codex 실행 방식

백엔드는 업로드된 이미지를 작업 폴더에 저장한 뒤 아래 형태로 Codex를 호출합니다.

```bash
codex exec --skip-git-repo-check --sandbox=workspace-write --image "$INPUT_IMAGE"
```

프롬프트는 표준입력으로 전달하며, Codex에게 `imagegen` 스킬을 사용하고 결과를 `output.png`로 저장하도록 지시합니다.
