import { collection, getDocs } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { db, onAuthChange } from "../../assets/firebase-auth-default.js?v=20261117-photography";

const ADMIN_EMAIL = "museumst@gmail.com";
const PAGE_SIZE = 30;
const PRELOAD_CONCURRENCY = 2;
const isEmbedded = new URLSearchParams(window.location.search).has("embed");
const frame = window.frameElement;
const photoGrid = document.querySelector("#photo-grid");
const pagination = document.querySelector("#photo-pagination");
const pageNumbers = document.querySelector("#photo-page-numbers");
const pagePrev = document.querySelector("#photo-page-prev");
const pageNext = document.querySelector("#photo-page-next");
const searchInput = document.querySelector("#photo-search");
const uploadLink = document.querySelector("#upload-link");
const authName = document.querySelector("#auth-name");
const slider = document.querySelector("#photo-slider");
const sliderPreview = document.querySelector("#slider-preview");
const sliderError = document.querySelector("#slider-error");
const sliderCaption = document.querySelector("#slider-caption");
const sliderClose = document.querySelector("#slider-close");
const sliderPrev = document.querySelector("#slider-prev");
const sliderNext = document.querySelector("#slider-next");

document.documentElement.classList.toggle("is-embedded", isEmbedded);

let photos;
let searchValue = "";
let page = 1;
let totalPages = 0;
let pagePhotos = [];
let thumbnailsReady = false;
let currentSlideIndex = 0;
let slideOriginal;
const originals = new Map();

function normalize(value = "") {
  return value.toLocaleLowerCase("ko-KR").replace(/[\s._/-]/g, "");
}

function formatTakenAt(value = "") {
  const [date, time] = value.split("T");
  if (!date) return "";
  return `${date.replace(/-/g, ".")} ${time || ""}`.trim();
}

function photoCaption(photo) {
  return [formatTakenAt(photo.takenAt), photo.place].filter(Boolean).join(" · ");
}

function matchesSearch(photo, searchValue) {
  const terms = searchValue.trim().split(/\s+/).filter(Boolean).map(normalize);
  if (!terms.length) return true;
  const text = normalize([photo.searchText, photoCaption(photo), ...(photo.tags || [])].join(" "));
  return terms.every((term) => text.includes(term));
}

function showOriginal(image) {
  slideOriginal?.remove();
  slideOriginal = image;
  sliderPreview.hidden = true;
  sliderPreview.removeAttribute("src");
  sliderCaption.before(image);
}

function startOriginal(photo, background) {
  // Storage uses no-store. Keep the image itself so opening it needs no second request.
  const image = new Image();
  const entry = { image, background, state: "loading" };
  originals.set(photo.imageUrl, entry);
  const finish = (state) => {
    if (originals.get(photo.imageUrl) !== entry) return;
    entry.state = state;
    if (slider.open && pagePhotos[currentSlideIndex]?.imageUrl === photo.imageUrl) {
      if (state === "loaded") showOriginal(image);
      else sliderError.hidden = false;
    }
    preloadPage();
  };
  image.onload = () => finish("loaded");
  image.onerror = () => finish("failed");
  image.alt = photoCaption(photo);
  image.fetchPriority = background ? "low" : "high";
  image.src = photo.imageUrl;
  return entry;
}

function preloadPage() {
  if (!thumbnailsReady || document.hidden || frame?.hidden) return;
  let slots = PRELOAD_CONCURRENCY - [...originals.values()]
    .filter(({ background, state }) => background && state === "loading").length;
  for (const photo of pagePhotos) {
    if (slots <= 0) break;
    if (!photo.imageUrl || originals.has(photo.imageUrl)) continue;
    startOriginal(photo, true);
    slots -= 1;
  }
}

function renderSlide() {
  const photo = pagePhotos[currentSlideIndex];
  if (!photo) return;
  slideOriginal?.remove();
  slideOriginal = undefined;
  sliderError.hidden = true;
  sliderCaption.textContent = photoCaption(photo);
  sliderPrev.disabled = currentSlideIndex === 0;
  sliderNext.disabled = currentSlideIndex === pagePhotos.length - 1;

  const entry = originals.get(photo.imageUrl);
  if (entry?.state === "loaded") {
    showOriginal(entry.image);
    return;
  }
  sliderPreview.hidden = !photo.thumbnailUrl || photo.thumbnailUrl === photo.imageUrl;
  sliderPreview.alt = photoCaption(photo);
  if (sliderPreview.hidden) sliderPreview.removeAttribute("src");
  else sliderPreview.src = photo.thumbnailUrl;
  if (!photo.imageUrl) sliderError.hidden = false;
  else if (entry?.state === "loading") entry.image.fetchPriority = "high";
  else startOriginal(photo, false);
}

function openSlider(index) {
  currentSlideIndex = index;
  renderSlide();
  slider.showModal();
}

function moveSlide(direction) {
  const nextIndex = currentSlideIndex + direction;
  if (nextIndex < 0 || nextIndex >= pagePhotos.length) return;
  currentSlideIndex = nextIndex;
  renderSlide();
}

function renderPagination() {
  pagination.hidden = totalPages < 2;
  pagePrev.disabled = page <= 1;
  pageNext.disabled = page >= totalPages;
  pageNumbers.replaceChildren();
  if (pagination.hidden) return;

  const start = Math.max(1, Math.min(page - 2, totalPages - 4));
  for (let number = start; number <= Math.min(start + 4, totalPages); number += 1) {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = String(number);
    button.setAttribute("aria-label", `${number} 페이지`);
    if (number === page) button.setAttribute("aria-current", "page");
    button.addEventListener("click", () => goToPage(number));
    pageNumbers.append(button);
  }
}

function renderPhotos() {
  if (!photos) return;
  const matchingPhotos = photos.filter((photo) => matchesSearch(photo, searchValue));
  totalPages = Math.ceil(matchingPhotos.length / PAGE_SIZE);
  page = Math.min(page, Math.max(1, totalPages));
  const start = (page - 1) * PAGE_SIZE;
  const currentPhotos = matchingPhotos.slice(start, start + PAGE_SIZE);
  pagePhotos = currentPhotos;
  thumbnailsReady = false;
  if (slider.open) slider.close();
  const pageUrls = new Set(pagePhotos.map((photo) => photo.imageUrl));
  for (const [url, { image }] of originals) {
    if (pageUrls.has(url)) continue;
    originals.delete(url);
    image.removeAttribute("src");
  }

  photoGrid.replaceChildren();
  renderPagination();

  if (!pagePhotos.length) {
    const message = document.createElement("p");
    message.className = "photo-message photo-empty";
    message.textContent = photos.length ? "검색 결과가 없습니다." : "아직 등록된 사진이 없습니다.";
    photoGrid.append(message);
    return;
  }

  const firstThumbnails = [];
  pagePhotos.forEach((photo, index) => {
    const card = document.createElement("button");
    card.className = "photo-card";
    card.type = "button";
    card.setAttribute("aria-label", `${photoCaption(photo)} 사진 크게 보기`);

    const image = document.createElement("img");
    image.alt = photoCaption(photo);
    image.loading = index < 3 ? "eager" : "lazy";
    image.src = photo.thumbnailUrl || photo.imageUrl;
    if (index < 3) firstThumbnails.push(image);

    card.append(image);
    card.addEventListener("click", () => openSlider(index));
    photoGrid.append(card);
  });
  Promise.allSettled(firstThumbnails.map((image) => image.decode())).then(() => {
    if (pagePhotos !== currentPhotos) return;
    thumbnailsReady = true;
    preloadPage();
  });
}

function scrollToGallery() {
  window.scrollTo(0, 0);
  if (!frame?.parentElement?.classList.contains("is-mobile-flow")) return;
  const parent = frame.ownerDocument.defaultView;
  requestAnimationFrame(() => {
    parent.scrollTo(0, parent.scrollY + frame.getBoundingClientRect().top);
  });
}

function goToPage(number) {
  if (number === page || number < 1 || number > totalPages) return;
  page = number;
  renderPhotos();
  photoGrid.focus({ preventScroll: true });
  scrollToGallery();
}

function updateSearch(value) {
  if (value === searchValue) return;
  searchValue = value;
  page = 1;
  renderPhotos();
  window.scrollTo(0, 0);
}

async function loadPhotos() {
  try {
    // Use only the capture month, even for older records that include a day and time.
    const snapshot = await getDocs(collection(db, "photos"));
    photos = snapshot.docs.map((item) => ({ id: item.id, ...item.data() })).sort((a, b) =>
      (b.takenAt || "").slice(0, 7).localeCompare((a.takenAt || "").slice(0, 7))
      || (b.createdAt?.toMillis?.() ?? 0) - (a.createdAt?.toMillis?.() ?? 0));
    renderPhotos();
  } catch (error) {
    console.error(error);
    photoGrid.innerHTML = '<p class="photo-message photo-empty">사진을 불러오지 못했습니다.</p>';
  }
}

searchInput.form.addEventListener("submit", (event) => event.preventDefault());
searchInput.addEventListener("input", () => updateSearch(searchInput.value));
window.addEventListener("message", (event) => {
  if (event.origin !== window.location.origin || event.data?.type !== "photography-search") return;
  searchInput.value = typeof event.data.value === "string" ? event.data.value : "";
  updateSearch(searchInput.value);
});
pagePrev.addEventListener("click", () => goToPage(page - 1));
pageNext.addEventListener("click", () => goToPage(page + 1));
document.addEventListener("visibilitychange", preloadPage);
if (frame) new MutationObserver(preloadPage).observe(frame, { attributeFilter: ["hidden"] });
sliderClose.addEventListener("click", () => slider.close());
sliderPrev.addEventListener("click", () => moveSlide(-1));
sliderNext.addEventListener("click", () => moveSlide(1));
slider.addEventListener("click", (event) => {
  if (event.target === slider || event.target === slideOriginal || event.target === sliderPreview) slider.close();
});
slider.addEventListener("close", () => {
  if (slider.open) return;
  slideOriginal?.remove();
  slideOriginal = undefined;
  sliderPreview.removeAttribute("src");
});
document.addEventListener("keydown", (event) => {
  if (!slider.open) return;
  if (event.key === "ArrowLeft") {
    event.preventDefault();
    moveSlide(-1);
  }
  if (event.key === "ArrowRight") {
    event.preventDefault();
    moveSlide(1);
  }
});

onAuthChange((user) => {
  const isAdmin = user?.email === ADMIN_EMAIL;
  uploadLink.hidden = !isAdmin;
  authName.hidden = !user;
  authName.textContent = user?.displayName || user?.email || "";
});

window.lucide?.createIcons();
loadPhotos();
