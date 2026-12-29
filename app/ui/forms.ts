import { $, esc } from '../core/dom';
import { cover, coverTitle, confirmSheetHtml } from '../kit/ui';
import { needBook, nextLibraryOrder } from '../core/library';
import { compressCover } from '../features/covers';
import type { Ctx } from '../core/context';

// 书籍表单、简单输入表单、确认删除弹层、封面选择与表单提交。
// 书架（新建/修改/删除书籍、新建/重命名分组）与章节页（删除确认）经组装层从这里注入。
type Forms = {
  bookForm(edit?: boolean): void;
  inputForm(title: string, label: string, action: string, value?: string): void;
  confirmSheet(title: string, message: string, action: string): void;
  install(): void;
};

export function createForms(ctx: Ctx): Forms {
  const state = ctx.state;
  function bookForm(edit = false) {
    const b = edit ? needBook(state) : { id: Date.now(), name: '', author: '', description: '', image: undefined };
    ctx.openSheet(
      edit ? '修改书籍信息' : '新建书籍',
      `<form id="book-form" data-edit="${edit}" data-id="${b.id}">
        <div class="book-fields">
          <button class="cover-picker" type="button" aria-label="选择封面" data-action="choose-cover">
            ${cover({ id: b.id, name: b.name, author: b.author, image: b.image })}
            <span>选择封面</span>
          </button>
          <input type="file" id="cover-file" accept="image/*" aria-label="选择封面图片" hidden>
          <label class="form-field"><span>书名</span>
            <input id="book-name" required maxlength="40" value="${esc(b.name)}">
          </label>
          <label class="form-field"><span>作者</span>
            <input id="book-author" maxlength="40" value="${esc(b.author)}">
          </label>
        </div>
        <button type="button" class="text-action" id="reset-cover" ${b.image ? '' : 'hidden'}>使用默认封面</button>
        <label class="form-field"><span>简介</span>
          <textarea id="book-description" maxlength="600">${esc(b.description || '')}</textarea>
        </label>
        <div class="error" id="form-error" role="alert"></div>
        <button class="primary" type="submit">${edit ? '完成' : '创建'}</button>
      </form>`,
    );
    $('#reset-cover').onclick = () => {
      const name = $<HTMLInputElement>('#book-name').value.trim();
      const author = $<HTMLInputElement>('#book-author').value.trim();
      $('.cover-picker').innerHTML = cover({ id: b.id, name, author }) + '<span>选择封面</span>';
      $('#reset-cover').hidden = true;
    };
  }

  function inputForm(title: string, label: string, action: string, value = "") {
    ctx.openSheet(
      title,
      `<form id="simple-form" data-kind="${action}"><label class="form-field"><span>${label}</span><input id="simple-value" required maxlength="80" value="${esc(value)}" autofocus></label><button class="primary">${action === 'group' ? '创建' : '保存'}</button></form>`,
    );
    $<HTMLInputElement>('#simple-value').focus();
  }

  function confirmSheet(title: string, message: string, action: string) {
    ctx.openSheet(title, confirmSheetHtml(message, action));
  }

  // 封面选择与两个表单的提交处理。
  function install() {
    document.addEventListener("change", async (e) => {
      if (!(e.target instanceof HTMLInputElement)) return;
      const el = e.target;
      const file = el.files?.[0];
      if (el.id !== "cover-file" || !file) return;
      const error = $('#form-error');
      error.textContent = '';
      el.value = '';
      if (!file.type.startsWith('image/')) {
        error.textContent = '请选择图片文件';
        return;
      }
      const submit = $<HTMLButtonElement>('#book-form button[type="submit"]');
      const picker = $<HTMLButtonElement>('.cover-picker');
      const reset = $<HTMLButtonElement>('#reset-cover');
      submit.disabled = picker.disabled = reset.disabled = true;
      try {
        const image = await compressCover(file);
        if (!picker.isConnected) return;
        picker.innerHTML = `<div class="cover has-image"><img src="${esc(image)}" alt="封面预览"></div><span>选择封面</span>`;
        reset.hidden = false;
      } catch {
        error.textContent = '无法读取这张图片，请换一张';
      } finally {
        submit.disabled = picker.disabled = reset.disabled = false;
      }
    });
    document.addEventListener('input', (e) => {
      if (!(e.target instanceof HTMLInputElement)) return;
      if (e.target.id === 'book-name') {
        const title = ctx.sheet.querySelector('.cover-picker strong');
        if (title) {
          const { size, lines } = coverTitle(e.target.value.trim());
          const print = title.closest('.print');
          print?.classList.toggle('long-title', !!size);
          print?.classList.toggle('extended', size.includes('extended'));
          title.innerHTML = lines;
        }
      } else if (e.target.id === 'book-author') {
        const author = ctx.sheet.querySelector('.cover-picker small');
        if (author) author.textContent = e.target.value.trim();
      }
    });
    document.addEventListener("submit", (e) => {
      e.preventDefault();
      if (!(e.target instanceof HTMLFormElement)) return;
      const f = e.target;
      if (f.id === "book-form") {
        const name = $<HTMLInputElement>("#book-name").value.trim();
        if (!name) {
          $("#form-error").textContent = "书名不能为空";
          return;
        }
        const values = {
          name,
          author: $<HTMLInputElement>("#book-author").value.trim(),
          description: $<HTMLTextAreaElement>("#book-description").value.trim(),
          image: f.querySelector<HTMLImageElement>('.cover-picker img')?.getAttribute('src') ?? undefined,
        };
        if (f.dataset.edit === "true") {
          Object.assign(needBook(state), values);
        } else {
          const created = {
            ...values,
            id: Number(f.dataset.id),
            group: state.folder,
            libraryOrder: nextLibraryOrder(state, state.folder),
            chapters: [],
          };
          state.books.push(created);
          state.book = created.id;
          state.chapter = 0;
          state.page = 'chapters';
        }
        ctx.closeSheet();
        ctx.render();
      }
      if (f.id === "simple-form") {
        const value = $<HTMLInputElement>("#simple-value").value.trim();
        if (!value) return;
        const kind = f.dataset.kind;
        if (kind === "group") state.groups.push({ id: Date.now(), name: value, libraryOrder: nextLibraryOrder(state, null) });
        if (kind === "rename-group") {
          // 重命名只在选中的分组上触发，activeGroup 必已设置。
          const group = state.groups.find((g) => g.id === state.activeGroup);
          if (group) group.name = value;
        }
        ctx.closeSheet();
        ctx.render();
      }
    });
  }

  return { bookForm, inputForm, confirmSheet, install };
}
