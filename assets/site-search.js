import { collection, getDocs, orderBy, query } from "https://www.gstatic.com/firebasejs/10.12.0/firebase-firestore.js";
import { db } from "./firebase-auth-default.js?v=20260607";
import { comparePhotos, matchesPhoto, matchesText, photoCaption, searchTerms } from "./public-search.js?v=site-search";

const form = document.querySelector("#site-search-form");
const input = document.querySelector("#site-search-query");
const status = document.querySelector("#site-search-status");
const results = document.querySelector("#site-search-results");
let shownQuery;
let requestId = 0;

function plainText(html = "") {
  const template = document.createElement("template");
  template.innerHTML = html;
  template.content.querySelectorAll("script, style").forEach((element) => element.remove());
  template.content.querySelectorAll("p, li, blockquote, br").forEach((element) => element.after(" "));
  return template.content.textContent.replace(/\s+/g, " ").trim();
}

function excerpt(text, value) {
  const lower = text.toLocaleLowerCase("ko-KR");
  const match = value.toLocaleLowerCase("ko-KR").split(/\s+/)
    .map((word) => lower.indexOf(word)).find((index) => index >= 0) ?? 0;
  const start = Math.max(0, match - 36);
  const end = start + 132;
  return `${start ? "…" : ""}${text.slice(start, end).trim()}${text.length > end ? "…" : ""}`;
}

function resultLink(key, id, label) {
  const link = document.createElement("a");
  const url = new URL(".", window.location.href);
  url.searchParams.set(key, id);
  link.href = url;
  link.className = "site-search-result";
  link.textContent = label;
  return link;
}

function photoResult(photo) {
  const caption = photoCaption(photo);
  const label = [caption, ...(photo.tags || [])].filter(Boolean).join(" · ");
  const link = resultLink("photo", photo.id, label || "사진 보기");
  if (photo.thumbnailUrl) {
    const image = document.createElement("img");
    image.src = photo.thumbnailUrl;
    image.alt = "";
    image.loading = "lazy";
    link.prepend(image);
  }
  return link;
}

function reviewResult(post, value) {
  const link = resultLink("review", post.id, "");
  const text = document.createElement("span");
  text.textContent = excerpt(post.text, value);
  const date = post.createdAt?.toDate?.();
  if (date) {
    const time = document.createElement("time");
    time.className = "site-search-date";
    time.dateTime = date.toISOString();
    time.textContent = date.toLocaleDateString("ko-KR");
    text.append(time);
  }
  link.append(text);
  return link;
}

function renderGroup(name, records, makeLink) {
  const section = document.createElement("section");
  const heading = document.createElement("h2");
  heading.textContent = records ? `${name} (${records.length})` : name;
  section.append(heading);
  if (!records?.length) {
    const message = document.createElement("p");
    message.textContent = records ? "검색 결과가 없습니다." : "검색 결과를 불러오지 못했습니다.";
    section.append(message);
  } else {
    const list = document.createElement("ul");
    for (const record of records) {
      const item = document.createElement("li");
      item.append(makeLink(record));
      list.append(item);
    }
    section.append(list);
  }
  results.append(section);
}

async function runSearch(value) {
  shownQuery = value;
  input.value = value;
  const id = ++requestId;
  const terms = searchTerms(value);
  results.replaceChildren();
  status.textContent = terms.length ? "검색 중입니다." : "";
  if (!terms.length) return;

  const [photos, reviews] = await Promise.allSettled([
    getDocs(collection(db, "photos")).then(({ docs }) => docs.map((doc) => ({ ...doc.data(), id: doc.id }))
      .filter((photo) => matchesPhoto(photo, terms)).sort(comparePhotos)),
    getDocs(query(collection(db, "boardPosts"), orderBy("createdAt", "desc"))).then(({ docs }) => docs
      .map((doc) => ({ ...doc.data(), id: doc.id }))
      .filter((post) => (post.section ?? "review") === "review")
      .map((post) => ({ ...post, text: plainText(post.bodyHtml) }))
      .filter((post) => matchesText(post.text, terms))),
  ]);

  if (id !== requestId) return;
  renderGroup("Photos", photos.value, photoResult);
  renderGroup("Review", reviews.value, (post) => reviewResult(post, value));
  const count = (photos.value?.length ?? 0) + (reviews.value?.length ?? 0);
  status.textContent = photos.status === "fulfilled" && reviews.status === "fulfilled"
    ? `검색 결과 ${count}개` : `표시된 검색 결과 ${count}개`;
}

export function showSearch(value) {
  if (value !== shownQuery) runSearch(value);
}

form.addEventListener("submit", (event) => {
  event.preventDefault();
  const value = input.value.trim();
  const url = new URL(window.location.href);
  url.searchParams.set("q", value);
  history.replaceState(history.state, "", url);
  runSearch(value);
});
