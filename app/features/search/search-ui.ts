import { $, esc } from '../../core/dom';
import { icon } from '../../kit/ui';
import { chapterBatches, loadWindow, readChapters } from '../../data/content';
import { needBook } from '../../core/library';
import { SearchClient } from '../editor/search-client';
import type { SearchDocument, SearchHit } from '../editor/text-tools';
import { displayBody } from '../reader/display';
import type { ActionHandler, Ctx, PageModule } from '../../core/context';

// 全文和书名搜索、查找替换面板与命中跳转。
// 编辑器的 find 工具和书架搜索经组装层从这里注入。
type SearchUi = PageModule & {
  search(scope?: string, replace?: boolean, initial?: string): void;
  searchBooks(): void;
  searchHit(): { chapterId: string; offset: number } | null;
  afterReplace(): void;
};

export function createSearchUi(ctx: Ctx): SearchUi {
  const state = ctx.state;
  const searchBody = (chapter: { body: string }) => state.page === 'reader' ? displayBody(chapter, state.readPrefs.tidy) : chapter.body;
  let searchPage = 0;
  let searchRevision = 0;
  let searchTimer: ReturnType<typeof setTimeout> | undefined;
  let searchIdleTimer: ReturnType<typeof setTimeout> | undefined;
  const searchClient = new SearchClient();
  let currentHits: SearchHit[] = [];
  let selectedMatch: SearchHit | null = null;
  const keywords: Record<'titles' | 'global' | 'book' | 'chapter', string> = { titles: '', global: '', book: '', chapter: '' };
  let shelfSearchTab: 'title' | 'text' = 'title';
  const shelfVisited = { title: true, text: false };

  // A modal search cannot be edited behind the sheet. Reuse counts only
  // while paging the same query, not after typing/replacement or reopening.
  let counts: number[] = [];
  async function collect(scope: keyof typeof keywords, query: string, page: number, revision: number) {
    const hits: SearchHit[] = [];
    let total = 0, group = 0;
    const first = page * 50;
    for (const b of scope === 'global' ? state.books : [needBook(state)]) {
      const chapters = scope === 'chapter' ? [b.chapters[state.chapter]] : b.chapters;
      for (const batch of chapterBatches(chapters)) {
        const known = counts[group++];
        if (known !== undefined && (total + known <= first || hits.length === 50)) {
          total += known;
          continue;
        }
        const documents: SearchDocument[] = [];
        for await (const c of readChapters(batch)) {
          if (revision !== searchRevision) throw new DOMException('搜索已更新', 'AbortError');
          documents.push({ bookId: b.id, chapterId: c.id, title: c.name, bookName: b.name, body: searchBody(c) });
        }
        const offset = Math.max(0, first - total);
        const localPage = Math.floor(offset / 50);
        const result = await searchClient.search(documents, query, localPage);
        if (revision !== searchRevision) throw new DOMException('搜索已更新', 'AbortError');
        counts[group - 1] = result.total;
        total += result.total;
        if (hits.length < 50) {
          hits.push(...result.hits.slice(offset % 50, offset % 50 + 50 - hits.length));
          if (hits.length < 50 && (localPage + 1) * 50 < result.total) {
            const next = await searchClient.search(documents, query, localPage + 1);
            hits.push(...next.hits.slice(0, 50 - hits.length));
          }
        }
      }
    }
    return { hits, total };
  }

  function searchResults(paging = false) {
    if (!paging) counts = [];
    clearTimeout(searchTimer);
    searchClient.cancel();
    const revision = ++searchRevision;
    const q = $<HTMLInputElement>("#query").value;
    const scope = $<HTMLInputElement>("#query").dataset.scope as keyof typeof keywords;
    if (scope in keywords) keywords[scope] = q;
    if (scope === "titles") {
      const matches = q.trim()
        ? state.books.filter((b) =>
            b.name.toLocaleLowerCase().includes(q.trim().toLocaleLowerCase()),
          )
        : [];
      $("#search-results").innerHTML = !q.trim()
        ? ''
        : matches.length
          ? matches
              .map(
                (b) =>
                  `<button class="result" data-action="found-book:${b.id}"><strong>${esc(b.name)}</strong>${b.author ? `<small>${esc(b.author)}</small>` : ''}</button>`,
              )
              .join("")
          : '<div class="empty">没有找到这本书</div>';
      return;
    }
    currentHits = [];
    if (!q) {
      $("#search-results").replaceChildren();
      return;
    }
    $("#search-results").textContent = '正在查找…';
    searchTimer = setTimeout(async () => {
      clearTimeout(searchIdleTimer);
      searchIdleTimer = setTimeout(() => searchClient.dispose(), 60_000);
      try {
        const { hits, total } = await collect(scope, q, searchPage, revision);
        if (revision !== searchRevision || !$("#search-results")) return;
        currentHits = hits;
        $("#search-results").innerHTML = total
          ? `<p class="hint">${total} 处匹配${total > 50 ? ` · ${searchPage + 1}/${Math.ceil(total / 50)}` : ''}</p>` +
            hits.map((hit, index) => {
              const group = index === 0 || hit.chapterId !== hits[index - 1].chapterId;
              const heading = group && scope !== 'chapter'
                ? `<strong>${esc(hit.title)}</strong>${scope === 'global' ? `<small>${esc(hit.bookName)}</small>` : ''}` : '';
              const selected = $("#replacement") ? `aria-pressed="${index === 0}"` : '';
              return `<button class="result" data-action="match-hit:${index}" ${selected} aria-description="${esc(hit.bookName)}，${esc(hit.title)}">
                ${heading}<p>${esc(hit.before)}<mark>${esc(hit.match)}</mark>${esc(hit.after)}</p>
              </button>`;
            }).join('') +
            (total > 50 ? `<div class="search-actions"><button class="text-action" data-action="search-page:-1" ${searchPage === 0 ? 'disabled' : ''}>上一页</button><button class="text-action" data-action="search-page:1" ${(searchPage + 1) * 50 >= total ? 'disabled' : ''}>下一页</button></div>` : '')
          : '<div class="empty">没有找到匹配内容</div>';
      } catch (error) {
        // 搜索线程只会抛 Error 或 AbortError 的 DOMException；其余形态按原文案显示。
        const name = error instanceof Error ? error.name : error instanceof DOMException ? error.name : undefined;
        if (revision === searchRevision && $("#search-results") && name !== 'AbortError') $("#search-results").textContent = '搜索失败：' + (error instanceof Error ? error.message : String(error));
      }
    }, paging ? 0 : 115);
  }

  function search(scope = "book", replace = false, initial?: string) {
    searchPage = 0;
    selectedMatch = null;
    const key = scope as keyof typeof keywords;
    if (initial !== undefined && key in keywords) keywords[key] = initial;
    const keyword = key in keywords ? keywords[key] : '';
    ctx.openSheet(
      replace
        ? "查找替换"
        : scope === "global"
          ? "全部书籍搜索"
          : scope === "chapter"
            ? "本章搜索"
            : "本书搜索",
      `<div class="search-input">${icon("search")}<input id="query" aria-label="搜索文本" placeholder="查找正文" data-scope="${scope}" value="${esc(keyword)}"></div>${replace ? '<label class="form-field"><span>替换为</span><input id="replacement" placeholder="留空即删除"></label><div class="search-actions"><button class="text-action" data-action="replace-one">替换这一处</button><button class="text-action" data-action="replace">替换本章全部</button></div>' : ""}<div id="search-results"></div>`,
    );
    if (replace) {
      const label = document.createElement('label');
      label.className = 'row';
      label.innerHTML = '<span>替换范围</span><select aria-label="替换范围"><option value="chapter">当前章</option><option value="book">整本书</option></select>';
      $('.sheet-content', ctx.sheet).prepend(label);
      const select = label.querySelector('select');
      if (select) select.onchange = event => {
        const target = event.target instanceof HTMLSelectElement ? event.target : null;
        if (!target) return;
        $<HTMLInputElement>('#query').dataset.scope = target.value;
        $('[data-action="replace"]').textContent = target.value === 'book' ? '预览全书替换' : '替换本章全部';
        searchPage = 0;
        selectedMatch = null;
        searchResults();
      };
    }
    $<HTMLInputElement>('#query').focus();
    if (keyword) searchResults();
  }

  function searchBooks(tab: 'title' | 'text' = shelfSearchTab) {
    const current = ctx.sheet.querySelector<HTMLInputElement>('#query');
    if (current && ctx.sheet.querySelector('[data-action^="search-tab:"]')) {
      const source = current.dataset.scope === 'titles' ? 'title' : 'text';
      const sourceScope = source === 'title' ? 'titles' : 'global';
      keywords[sourceScope] = current.value;
      if (!shelfVisited[tab]) keywords[tab === 'title' ? 'titles' : 'global'] = current.value;
    }
    shelfSearchTab = tab;
    shelfVisited[tab] = true;
    const keyword = keywords[tab === 'title' ? 'titles' : 'global'];
    const scope = tab === 'title' ? 'titles' : 'global';
    ctx.openSheet(
      '搜索',
      `<div class="sheet-tabs" role="tablist" aria-label="搜索范围"><button role="tab" aria-selected="${tab === 'title'}" class="${tab === 'title' ? 'active' : ''}" data-action="search-tab:title">书名</button><button role="tab" aria-selected="${tab === 'text'}" class="${tab === 'text' ? 'active' : ''}" data-action="search-tab:text">全文</button></div><div class="search-input">${icon('search')}<input id="query" aria-label="${tab === 'title' ? '书名' : '搜索文本'}" placeholder="${tab === 'title' ? '输入书名' : '查找正文'}" data-scope="${scope}" value="${esc(keyword)}"></div><div id="search-results"></div>`,
    );
    $<HTMLInputElement>('#query').focus();
    if (keyword) searchResults();
  }

  function openSearch(_arg?: string, _arg2?: string, _arg3?: string, raw?: string) {
    const kind = (raw ?? '').split(':')[0];
    search(
      kind === "global-search"
        ? "global"
        : kind === "chapter-search"
          ? "chapter"
          : "book",
    );
  }

  // 关面板取消当前搜索；保留最后一个小批次供重新打开。
  function install() {
    ctx.sheet.addEventListener('close', () => {
      searchRevision++;
      currentHits = [];
      selectedMatch = null;
      counts = [];
      clearTimeout(searchTimer);
      searchClient.cancel();
    });
    document.addEventListener('input', (event) => {
      if (!(event.target instanceof HTMLInputElement)) return;
      if (event.target.id === 'query') {
        searchPage = 0;
        selectedMatch = null;
        searchResults();
      }
    });
  }

  const actions: Record<string, ActionHandler> = {
    'global-search': openSearch,
    'book-search': openSearch,
    'chapter-search': openSearch,
    'search-tab'(arg) {
      if (arg === 'title' || arg === 'text') searchBooks(arg);
    },
    'search-page'(arg) {
      searchPage = Math.max(0, searchPage + Number(arg));
      selectedMatch = null;
      searchResults(true);
    },
    async 'match-hit'(arg) {
      const hit = currentHits[Number(arg)];
      if (!hit) return;
      if ($("#replacement")) {
        selectedMatch = hit;
        ctx.sheet.querySelectorAll<HTMLElement>('.result').forEach(element => element.setAttribute('aria-pressed', String(element.dataset.action === 'match-hit:' + arg)));
        return;
      }
      const targetBook = state.books.find(b => b.id === hit.bookId);
      const index = targetBook?.chapters.findIndex(c => c.id === hit.chapterId);
      const targetChapter = targetBook && index !== undefined && index >= 0 ? targetBook.chapters[index] : undefined;
      const revision = searchRevision;
      if (targetBook && index !== undefined && index >= 0) {
        await loadWindow(targetBook.chapters, index, state.tab === 'read' ? 2 : 0);
        if (revision !== searchRevision || !ctx.sheet.open) return;
      }
      if (!targetChapter || searchBody(targetChapter).slice(hit.offset, hit.offset + hit.match.length) !== hit.match) {
        ctx.toast('匹配内容已变化，请重新搜索');
        searchResults();
        return;
      }
      const chapterIndex = index!;
      const session = state.page === 'reader' && state.book === hit.bookId ? ctx.reader.session() : null;
      if (!session) ctx.dispose();
      state.book = hit.bookId;
      state.chapter = chapterIndex;
      if (session) {
        session.jump(chapterIndex);
        ctx.closeSheet();
        requestAnimationFrame(() => ctx.editor.locateText(hit.offset, hit.match.length));
        return;
      }
      state.page = state.tab === "read" ? "reader" : "editor";
      if (state.page === 'reader') state.reading[state.book] = { chapter: chapterIndex, chapterId: hit.chapterId, scroll: 0 };
      ctx.closeSheet();
      ctx.render();
      requestAnimationFrame(() => ctx.editor.locateText(hit.offset, hit.match.length));
    },
  };

  return {
    actions,
    install,
    search,
    searchBooks,
    searchHit: () => selectedMatch || currentHits[0],
    afterReplace: () => { selectedMatch = null; searchPage = 0; searchResults(); },
  };
}
