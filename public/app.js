const fileInput = document.querySelector("#fileInput");
const convertBtn = document.querySelector("#convertBtn");
const statusEl = document.querySelector("#status");
const inputPreview = document.querySelector("#inputPreview");
const outputPreview = document.querySelector("#outputPreview");
const dropZone = document.querySelector("#dropZone");

let selectedFile = null;

fileInput.addEventListener("change", () => {
  setFile(fileInput.files?.[0]);
});

dropZone.addEventListener("dragover", (event) => {
  event.preventDefault();
  dropZone.classList.add("dragover");
});

dropZone.addEventListener("dragleave", () => {
  dropZone.classList.remove("dragover");
});

dropZone.addEventListener("drop", (event) => {
  event.preventDefault();
  dropZone.classList.remove("dragover");
  setFile(event.dataTransfer.files?.[0]);
});

convertBtn.addEventListener("click", async () => {
  if (!selectedFile) return;

  convertBtn.disabled = true;
  statusEl.textContent = "Codex가 하찮은 선을 열심히 긋는 중입니다... 시간이 조금 걸릴 수 있어요.";
  outputPreview.removeAttribute("src");

  const formData = new FormData();
  formData.append("image", selectedFile);
  formData.append("style", document.querySelector("input[name='style']:checked")?.value || "trashline");

  try {
    const response = await fetch("/api/transform", {
      method: "POST",
      body: formData
    });

    if (!response.ok) {
      const error = await response.json().catch(() => ({}));
      throw new Error(error.error || `HTTP ${response.status}`);
    }

    const blob = await response.blob();
    outputPreview.src = URL.createObjectURL(blob);
    statusEl.textContent = "완료! 하찮음이 생성되었습니다.";
  } catch (error) {
    statusEl.textContent = `실패: ${error.message}`;
  } finally {
    convertBtn.disabled = !selectedFile;
  }
});

function setFile(file) {
  if (!file) return;
  if (!file.type.startsWith("image/")) {
    statusEl.textContent = "이미지 파일만 선택할 수 있습니다.";
    return;
  }
  selectedFile = file;
  inputPreview.src = URL.createObjectURL(file);
  outputPreview.removeAttribute("src");
  convertBtn.disabled = false;
  statusEl.textContent = "준비 완료. 변환 버튼을 눌러주세요.";
}
