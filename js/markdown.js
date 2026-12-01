/**
 * PairDocs: Pure Markdown <-> HTML Converters, Pasted HTML Sanitizer & Round-Trip Self-Test
 *
 * Pure module with zero UI coupling.
 * Exposes window.PairDocsMarkdown = { mdToHtml, htmlToMd, sanitizePastedHtml, runRoundTripSelfTest }.
 */
(function (root) {
  'use strict';

  const SAFE_LINK_RE = /^(https?:\/\/|mailto:|#|\/)/i;
  const SAFE_IMAGE_RE = /^(https?:\/\/|\/|data:image\/)/i;

  function escapeHtml(text) {
    return String(text)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function sanitizeUrl(url, allowDataImage) {
    const trimmed = String(url || '').trim();
    if (!trimmed) return '';
    const pattern = allowDataImage ? SAFE_IMAGE_RE : SAFE_LINK_RE;
    return pattern.test(trimmed) ? trimmed : '';
  }

  /* ========================================================================
     Markdown -> HTML
     ======================================================================== */

  function parseInline(rawText) {
    if (!rawText) return '';

    const tokens = [];
    function stash(html) {
      const key = `\u0000T${tokens.length}\u0000`;
      tokens.push(html);
      return key;
    }

    let text = String(rawText);

    // 1. Stash inline code spans (supports single or double backticks)
    text = text.replace(/``([\s\S]+?)``|`([^`\n]+?)`/g, function (_m, dbl, sgl) {
      const codeContent = dbl !== undefined ? dbl : sgl;
      return stash(`<code>${escapeHtml(codeContent)}</code>`);
    });

    // 2. Stash images ![alt](url) before links
    text = text.replace(/!\[([^\]]*)\]\(([^)\s]+)\)/g, function (_m, alt, src) {
      const safeSrc = sanitizeUrl(src, true);
      if (!safeSrc) return escapeHtml(alt || '');
      return stash(`<img src="${escapeHtml(safeSrc)}" alt="${escapeHtml(alt)}">`);
    });

    // 3. Stash links [label](url)
    text = text.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_m, label, href) {
      const safeHref = sanitizeUrl(href, false);
      const inner = parseInline(label);
      if (!safeHref) return inner;
      return stash(`<a href="${escapeHtml(safeHref)}">${inner}</a>`);
    });

    // 4. Stash explicit <u>...</u> underline tags
    text = text.replace(/<u>([\s\S]*?)<\/u>/gi, function (_m, inner) {
      return stash(`<u>${parseInline(inner)}</u>`);
    });

    // Escape remaining HTML special chars before applying inline markers
    text = escapeHtml(text);

    // 5. Bold (**text**)
    text = text.replace(/\*\*([^\n*][\s\S]*?[^\n*]|[^\n*])\*\*/g, '<strong>$1</strong>');

    // 6. Strikethrough (~~text~~)
    text = text.replace(/~~([^\n~][\s\S]*?[^\n~]|[^\n~])~~/g, '<del>$1</del>');

    // 7. Highlight (==text==)
    text = text.replace(/==([^\n=][\s\S]*?[^\n=]|[^\n=])==/g, '<mark>$1</mark>');

    // 8. Italic (*text*)
    text = text.replace(/(^|[^*])\*([^\n*][\s\S]*?[^\n*]|[^\n*])\*(?!\*)/g, '$1<em>$2</em>');

    // 9. Tag chips (#tag), only outside stashed tokens and tags
    text = text.replace(/(^|\s)#([A-Za-z][A-Za-z0-9_-]*)(?=\s|$|[.,;:!?])/g, function (
      _m,
      lead,
      tag
    ) {
      return `${lead}<span class="tag-chip" data-tag="${escapeHtml(tag)}">#${escapeHtml(tag)}</span>`;
    });

    // 10. Restore stashed tokens
    text = text.replace(/\u0000T(\d+)\u0000/g, function (_m, idx) {
      return tokens[Number(idx)] || '';
    });

    return text;
  }

  function isListLine(line) {
    return /^(\s*)(?:[-*+]\s+\[[ xX]\]\s+|[-*+]\s+|\d+\.\s+)/.test(line);
  }

  function parseListLine(line) {
    const taskMatch = line.match(/^(\s*)[-*+]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      return {
        indent: taskMatch[1].length,
        type: 'task',
        checked: taskMatch[2].toLowerCase() === 'x',
        text: taskMatch[3]
      };
    }
    const bulletMatch = line.match(/^(\s*)[-*+]\s+(.*)$/);
    if (bulletMatch) {
      return {
        indent: bulletMatch[1].length,
        type: 'ul',
        checked: false,
        text: bulletMatch[2]
      };
    }
    const orderedMatch = line.match(/^(\s*)(\d+)\.\s+(.*)$/);
    if (orderedMatch) {
      return {
        indent: orderedMatch[1].length,
        type: 'ol',
        checked: false,
        text: orderedMatch[3]
      };
    }
    return null;
  }

  function buildListHtml(lines, startIndex, baseIndent) {
    const first = parseListLine(lines[startIndex]);
    const listType = first.type; // 'ul' | 'ol' | 'task'
    const tag = listType === 'ol' ? 'ol' : 'ul';
    const classAttr = listType === 'task' ? ' class="task-list"' : '';
    const items = [];
    let i = startIndex;

    while (i < lines.length) {
      const parsed = parseListLine(lines[i]);
      if (!parsed || parsed.indent < baseIndent) break;

      if (parsed.indent > baseIndent) {
        // Nested list belongs to previous item
        if (items.length > 0) {
          const nested = buildListHtml(lines, i, parsed.indent);
          items[items.length - 1].children.push(nested.html);
          i = nested.nextIndex;
          continue;
        }
      }

      if (parsed.type !== listType && parsed.indent === baseIndent) {
        break;
      }

      items.push({
        type: parsed.type,
        checked: parsed.checked,
        text: parsed.text,
        children: []
      });
      i++;
    }

    const liHtml = items
      .map(function (item) {
        const nestedHtml = item.children.join('');
        if (item.type === 'task') {
          const checkedAttr = item.checked ? ' checked' : '';
          const checkedCls = item.checked ? ' is-checked' : '';
          return (
            `<li class="task-item${checkedCls}" data-task="true">` +
            `<input type="checkbox"${checkedAttr}>` +
            `<span class="task-text">${parseInline(item.text)}</span>` +
            `${nestedHtml}</li>`
          );
        }
        return `<li>${parseInline(item.text)}${nestedHtml}</li>`;
      })
      .join('');

    return {
      html: `<${tag}${classAttr}>${liHtml}</${tag}>`,
      nextIndex: i
    };
  }

  function splitTableRow(line) {
    const trimmed = line.trim().replace(/^\|/, '').replace(/\|$/, '');
    const cells = [];
    let current = '';
    for (let i = 0; i < trimmed.length; i++) {
      if (trimmed[i] === '\\' && trimmed[i + 1] === '|') {
        current += '|';
        i++;
      } else if (trimmed[i] === '|') {
        cells.push(current.trim());
        current = '';
      } else {
        current += trimmed[i];
      }
    }
    cells.push(current.trim());
    return cells;
  }

  function isTableSeparator(line) {
    const trimmed = line.trim();
    if (!trimmed.includes('|') && !/^:?-+:?$/.test(trimmed)) return false;
    const cells = splitTableRow(trimmed);
    return cells.length > 0 && cells.every(function (c) {
      return /^:?-{3,}:?$/.test(c);
    });
  }

  function mdToHtml(md) {
    const normalized = String(md || '').replace(/\r\n?/g, '\n');
    if (!normalized.trim()) {
      return '<p><br></p>';
    }

    const lines = normalized.split('\n');
    const blocks = [];
    let i = 0;

    while (i < lines.length) {
      const line = lines[i];

      // Blank line
      if (!line.trim()) {
        i++;
        continue;
      }

      // Fenced code block ```lang
      const fenceMatch = line.match(/^```([A-Za-z0-9_+-]*)\s*$/);
      if (fenceMatch) {
        const lang = fenceMatch[1] || '';
        const codeLines = [];
        i++;
        while (i < lines.length && !/^```\s*$/.test(lines[i])) {
          codeLines.push(lines[i]);
          i++;
        }
        if (i < lines.length && /^```\s*$/.test(lines[i])) {
          i++;
        }
        const langAttr = lang ? ` class="language-${escapeHtml(lang)}" data-lang="${escapeHtml(lang)}"` : '';
        blocks.push(`<pre><code${langAttr}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        continue;
      }

      // Headings 1-3
      const headingMatch = line.match(/^(#{1,3})\s+(.*)$/);
      if (headingMatch) {
        const level = headingMatch[1].length;
        blocks.push(`<h${level}>${parseInline(headingMatch[2])}</h${level}>`);
        i++;
        continue;
      }

      // Horizontal rule ---
      if (/^---+$/.test(line.trim())) {
        blocks.push('<hr>');
        i++;
        continue;
      }

      // Page break <!-- pagebreak -->
      if (/^<!--\s*pagebreak\s*-->$/i.test(line.trim())) {
        blocks.push(
          '<div class="preview-page-break" contenteditable="false" data-pagebreak="true"><span>Page Break</span></div>'
        );
        i++;
        continue;
      }

      // Pipe table
      if (
        line.includes('|') &&
        i + 1 < lines.length &&
        isTableSeparator(lines[i + 1])
      ) {
        const headers = splitTableRow(line);
        i += 2;
        const bodyRows = [];
        while (i < lines.length && lines[i].trim() && lines[i].includes('|')) {
          bodyRows.push(splitTableRow(lines[i]));
          i++;
        }
        const thHtml = headers
          .map(function (h) {
            return `<th>${parseInline(h)}</th>`;
          })
          .join('');
        const tbodyHtml = bodyRows
          .map(function (row) {
            const cells = headers.map(function (_h, idx) {
              return `<td>${parseInline(row[idx] || '')}</td>`;
            });
            return `<tr>${cells.join('')}</tr>`;
          })
          .join('');
        blocks.push(
          `<table><thead><tr>${thHtml}</tr></thead><tbody>${tbodyHtml}</tbody></table>`
        );
        continue;
      }

      // Blockquote & optional [!note] callout
      if (/^>\s?/.test(line)) {
        const quoteLines = [];
        while (i < lines.length && /^>\s?/.test(lines[i])) {
          quoteLines.push(lines[i].replace(/^>\s?/, ''));
          i++;
        }
        const firstLine = quoteLines[0] || '';
        const calloutMatch = firstLine.match(/^\[!(note|tip|warning|info)\]\s*(.*)$/i);
        if (calloutMatch) {
          const calloutType = calloutMatch[1].toLowerCase();
          const restLines = [calloutMatch[2]].concat(quoteLines.slice(1)).filter(function (l, idx) {
            return idx > 0 || l.length > 0;
          });
          const innerP = restLines
            .map(function (l) {
              return `<p>${parseInline(l)}</p>`;
            })
            .join('') || '<p></p>';
          blocks.push(
            `<blockquote class="callout" data-callout="${escapeHtml(calloutType)}">${innerP}</blockquote>`
          );
        } else {
          const innerP = quoteLines
            .map(function (l) {
              return `<p>${parseInline(l)}</p>`;
            })
            .join('');
          blocks.push(`<blockquote>${innerP}</blockquote>`);
        }
        continue;
      }

      // Lists (bullet, numbered, task)
      if (isListLine(line)) {
        const parsed = parseListLine(line);
        const result = buildListHtml(lines, i, parsed.indent);
        blocks.push(result.html);
        i = result.nextIndex;
        continue;
      }

      // Paragraph (consume contiguous non-blank, non-block-start lines)
      const paraLines = [];
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^```/.test(lines[i]) &&
        !/^#{1,3}\s+/.test(lines[i]) &&
        !/^---+$/.test(lines[i].trim()) &&
        !/^<!--\s*pagebreak\s*-->$/i.test(lines[i].trim()) &&
        !/^>\s?/.test(lines[i]) &&
        !isListLine(lines[i]) &&
        !(lines[i].includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1]))
      ) {
        paraLines.push(lines[i]);
        i++;
      }
      blocks.push(`<p>${paraLines.map(parseInline).join('<br>')}</p>`);
    }

    return blocks.join('');
  }

  /* ========================================================================
     HTML -> Markdown
     ======================================================================== */

  function serializeInline(node) {
    if (!node) return '';
    if (node.nodeType === 3) {
      return (node.nodeValue || '').replace(/\u200B/g, '');
    }
    if (node.nodeType !== 1) return '';

    const tag = node.tagName.toLowerCase();

    if (tag === 'br') {
      return '\n';
    }

    if (tag === 'img') {
      const src = node.getAttribute('src') || '';
      const alt = node.getAttribute('alt') || '';
      return src ? `![${alt}](${src})` : '';
    }

    if (tag === 'input' && node.getAttribute('type') === 'checkbox') {
      return '';
    }

    if (tag === 'code') {
      const text = node.textContent || '';
      if (text.includes('`')) {
        return `\`\`${text}\`\``;
      }
      return `\`${text}\``;
    }

    let inner = '';
    for (let i = 0; i < node.childNodes.length; i++) {
      inner += serializeInline(node.childNodes[i]);
    }

    switch (tag) {
      case 'strong':
      case 'b':
        return inner ? `**${inner}**` : '';
      case 'em':
      case 'i':
        return inner ? `*${inner}*` : '';
      case 'del':
      case 's':
      case 'strike':
        return inner ? `~~${inner}~~` : '';
      case 'u':
        return inner ? `<u>${inner}</u>` : '';
      case 'mark':
        return inner ? `==${inner}==` : '';
      case 'a': {
        const href = node.getAttribute('href') || '';
        return href ? `[${inner || href}](${href})` : inner;
      }
      case 'span':
        if (node.classList && node.classList.contains('tag-chip')) {
          const tagName = node.getAttribute('data-tag');
          return tagName ? `#${tagName}` : inner;
        }
        return inner;
      default:
        return inner;
    }
  }

  function cleanParagraphInline(el) {
    // Drop a trailing <br> placed by contenteditable browsers at the end of blocks
    let raw = '';
    const children = el.childNodes;
    for (let i = 0; i < children.length; i++) {
      const child = children[i];
      const isTrailingBr =
        i === children.length - 1 &&
        child.nodeType === 1 &&
        child.tagName.toLowerCase() === 'br';
      if (isTrailingBr) continue;
      raw += serializeInline(child);
    }
    return raw.replace(/\u00a0/g, ' ');
  }

  function serializeList(listEl, depth) {
    const indent = '  '.repeat(depth);
    const isOrdered = listEl.tagName.toLowerCase() === 'ol';
    const lines = [];
    let counter = 1;

    for (let i = 0; i < listEl.children.length; i++) {
      const li = listEl.children[i];
      if (li.tagName.toLowerCase() !== 'li') continue;

      let checkbox = null;
      let textParts = [];
      const nestedLists = [];

      for (let j = 0; j < li.childNodes.length; j++) {
        const child = li.childNodes[j];
        if (child.nodeType === 1) {
          const childTag = child.tagName.toLowerCase();
          if (childTag === 'ul' || childTag === 'ol') {
            nestedLists.push(child);
            continue;
          }
          if (childTag === 'input' && child.getAttribute('type') === 'checkbox') {
            checkbox = child;
            continue;
          }
        }
        textParts.push(serializeInline(child));
      }

      const itemText = textParts.join('').replace(/\n+$/g, '').trim();
      const isTask = li.getAttribute('data-task') === 'true' || checkbox !== null;

      if (isTask) {
        const isChecked = checkbox ? checkbox.checked || checkbox.hasAttribute('checked') : false;
        lines.push(`${indent}- [${isChecked ? 'x' : ' '}] ${itemText}`);
      } else if (isOrdered) {
        lines.push(`${indent}${counter}. ${itemText}`);
        counter++;
      } else {
        lines.push(`${indent}- ${itemText}`);
      }

      nestedLists.forEach(function (nested) {
        const nestedMd = serializeList(nested, depth + 1);
        if (nestedMd) lines.push(nestedMd);
      });
    }

    return lines.join('\n');
  }

  function serializeTable(tableEl) {
    const rows = [];
    const trList = tableEl.querySelectorAll('tr');
    trList.forEach(function (tr) {
      const cells = [];
      for (let i = 0; i < tr.children.length; i++) {
        const cell = tr.children[i];
        const tag = cell.tagName.toLowerCase();
        if (tag === 'th' || tag === 'td') {
          const text = cleanParagraphInline(cell).replace(/\|/g, '\\|').replace(/\n+/g, ' ').trim();
          cells.push(text);
        }
      }
      if (cells.length > 0) rows.push(cells);
    });

    if (rows.length === 0) return '';

    const colCount = rows[0].length;
    const headerLine = `| ${rows[0].join(' | ')} |`;
    const sepLine = `| ${Array(colCount).fill('---').join(' | ')} |`;
    const bodyLines = rows.slice(1).map(function (r) {
      const padded = Array.from({ length: colCount }, function (_v, idx) {
        return r[idx] || '';
      });
      return `| ${padded.join(' | ')} |`;
    });

    return [headerLine, sepLine].concat(bodyLines).join('\n');
  }

  function serializeBlockquote(bqEl) {
    const calloutType = bqEl.getAttribute('data-callout');
    const innerLines = [];

    for (let i = 0; i < bqEl.childNodes.length; i++) {
      const child = bqEl.childNodes[i];
      if (child.nodeType === 3) {
        const txt = (child.nodeValue || '').trim();
        if (txt) innerLines.push(txt);
      } else if (child.nodeType === 1) {
        const text = cleanParagraphInline(child);
        text.split('\n').forEach(function (l) {
          innerLines.push(l);
        });
      }
    }

    if (calloutType) {
      const first = innerLines[0] || '';
      const header = first ? `> [!${calloutType}] ${first}` : `> [!${calloutType}]`;
      const rest = innerLines.slice(1).map(function (l) {
        return `> ${l}`;
      });
      return [header].concat(rest).join('\n');
    }

    if (innerLines.length === 0) return '> ';
    return innerLines
      .map(function (l) {
        return `> ${l}`;
      })
      .join('\n');
  }

  function htmlToMd(rootEl) {
    if (!rootEl) return '';
    const blocks = [];

    for (let i = 0; i < rootEl.childNodes.length; i++) {
      const node = rootEl.childNodes[i];

      if (node.nodeType === 3) {
        const txt = (node.nodeValue || '').trim();
        if (txt) blocks.push(txt);
        continue;
      }

      if (node.nodeType !== 1) continue;

      const tag = node.tagName.toLowerCase();

      switch (tag) {
        case 'h1':
        case 'h2':
        case 'h3': {
          const level = Number(tag[1]);
          const text = cleanParagraphInline(node).trim();
          blocks.push(`${'#'.repeat(level)} ${text}`);
          break;
        }
        case 'h4':
        case 'h5':
        case 'h6': {
          const text = cleanParagraphInline(node).trim();
          blocks.push(`### ${text}`);
          break;
        }
        case 'pre': {
          const codeEl = node.querySelector('code');
          const rawCode = (codeEl ? codeEl.textContent : node.textContent) || '';
          const lang =
            (codeEl &&
              (codeEl.getAttribute('data-lang') ||
                ((codeEl.className || '').match(/language-([A-Za-z0-9_+-]+)/) || [])[1])) ||
            '';
          const cleanCode = rawCode.replace(/\n$/, '');
          blocks.push(`\`\`\`${lang}\n${cleanCode}\n\`\`\``);
          break;
        }
        case 'blockquote':
          blocks.push(serializeBlockquote(node));
          break;
        case 'ul':
        case 'ol': {
          const listMd = serializeList(node, 0);
          if (listMd) blocks.push(listMd);
          break;
        }
        case 'hr':
          blocks.push('---');
          break;
        case 'table': {
          const tableMd = serializeTable(node);
          if (tableMd) blocks.push(tableMd);
          break;
        }
        case 'img': {
          const src = node.getAttribute('src') || '';
          const alt = node.getAttribute('alt') || '';
          if (src) blocks.push(`![${alt}](${src})`);
          break;
        }
        case 'p':
        case 'div': {
          if (
            tag === 'div' &&
            ((node.classList && node.classList.contains('preview-page-break')) ||
              node.getAttribute('data-pagebreak') === 'true')
          ) {
            blocks.push('<!-- pagebreak -->');
            break;
          }
          const text = cleanParagraphInline(node).replace(/\n+$/g, '');
          if (text.trim()) {
            blocks.push(text);
          }
          break;
        }
        default: {
          const text = serializeInline(node).trim();
          if (text) blocks.push(text);
        }
      }
    }

    return blocks.join('\n\n');
  }

  /* ========================================================================
     Pasted HTML Sanitizer (strips Word/web styles & unsafe tags)
     ======================================================================== */

  function sanitizeNode(node, doc) {
    if (node.nodeType === 3) {
      return doc.createTextNode(node.nodeValue || '');
    }
    if (node.nodeType !== 1) return null;

    const rawTag = node.tagName.toLowerCase();

    // Strip hazardous or Word-specific non-content elements completely
    const dropTags = new Set([
      'script',
      'style',
      'meta',
      'link',
      'noscript',
      'iframe',
      'object',
      'embed',
      'svg',
      'form',
      'title',
      'xml'
    ]);
    if (dropTags.has(rawTag) || rawTag.includes(':')) {
      return null;
    }

    if (
      rawTag === 'div' &&
      ((node.classList && node.classList.contains('preview-page-break')) ||
        node.getAttribute('data-pagebreak') === 'true')
    ) {
      const pb = doc.createElement('div');
      pb.className = 'preview-page-break';
      pb.setAttribute('contenteditable', 'false');
      pb.setAttribute('data-pagebreak', 'true');
      const span = doc.createElement('span');
      span.textContent = 'Page Break';
      pb.appendChild(span);
      return pb;
    }

    const tagMap = {
      b: 'strong',
      i: 'em',
      s: 'del',
      strike: 'del',
      h4: 'h3',
      h5: 'h3',
      h6: 'h3',
      div: 'p',
      section: 'p',
      article: 'p'
    };

    const targetTag = tagMap[rawTag] || rawTag;
    const allowedTags = new Set([
      'h1',
      'h2',
      'h3',
      'p',
      'br',
      'strong',
      'em',
      'u',
      'del',
      'mark',
      'code',
      'pre',
      'a',
      'img',
      'ul',
      'ol',
      'li',
      'blockquote',
      'hr',
      'table',
      'thead',
      'tbody',
      'tr',
      'th',
      'td',
      'span'
    ]);

    if (!allowedTags.has(targetTag)) {
      const frag = doc.createDocumentFragment();
      for (let i = 0; i < node.childNodes.length; i++) {
        const cleanChild = sanitizeNode(node.childNodes[i], doc);
        if (cleanChild) frag.appendChild(cleanChild);
      }
      return frag;
    }

    if (targetTag === 'img') {
      const safeSrc = sanitizeUrl(node.getAttribute('src'), true);
      if (!safeSrc) return null;
      const img = doc.createElement('img');
      img.setAttribute('src', safeSrc);
      img.setAttribute('alt', node.getAttribute('alt') || '');
      return img;
    }

    if (targetTag === 'a') {
      const safeHref = sanitizeUrl(node.getAttribute('href'), false);
      const a = doc.createElement(safeHref ? 'a' : 'span');
      if (safeHref) a.setAttribute('href', safeHref);
      for (let i = 0; i < node.childNodes.length; i++) {
        const cleanChild = sanitizeNode(node.childNodes[i], doc);
        if (cleanChild) a.appendChild(cleanChild);
      }
      return a;
    }

    const out = doc.createElement(targetTag);
    for (let i = 0; i < node.childNodes.length; i++) {
      const cleanChild = sanitizeNode(node.childNodes[i], doc);
      if (cleanChild) out.appendChild(cleanChild);
    }

    // Drop empty wrapper paragraphs created from Word spacer elements
    if ((targetTag === 'p' || targetTag === 'span') && !out.textContent.trim() && !out.querySelector('img, br')) {
      return null;
    }

    return out;
  }

  function sanitizePastedHtml(rawHtml) {
    if (!rawHtml || typeof DOMParser === 'undefined') return '';
    const parser = new DOMParser();
    const parsed = parser.parseFromString(String(rawHtml), 'text/html');
    const cleanDoc = parsed.implementation.createHTMLDocument('');
    const container = cleanDoc.createElement('div');

    for (let i = 0; i < parsed.body.childNodes.length; i++) {
      const cleanChild = sanitizeNode(parsed.body.childNodes[i], cleanDoc);
      if (cleanChild) container.appendChild(cleanChild);
    }

    return container.innerHTML;
  }

  /* ========================================================================
     Round-Trip Self-Test (md -> html -> md)
     ======================================================================== */

  function runRoundTripSelfTest() {
    if (typeof document === 'undefined') return { ok: false, reason: 'No DOM available' };

    const sampleMd = [
      '# PairDocs Editorial Test',
      '## Typography & Inline Formatting',
      '### Subheading Three',
      'Regular text with **bold**, *italic*, ~~strikethrough~~, <u>underline</u>, `inlineCode()`, ==highlighted==, and #editorial.',
      'Visit [PairDocs](https://pairdocs.devs.surf) for details.',
      '![Sample Diagram](https://i.postimg.cc/example/diagram.png)',
      '- First bullet\n  - Nested bullet\n- Second bullet',
      '1. Step one\n  1. Sub-step A\n2. Step two',
      '- [ ] Draft outline\n- [x] Verify round-trip',
      '> A calm editorial blockquote.',
      '> [!note] Keep your Markdown clean and portable.',
      '---',
      '<!-- pagebreak -->',
      '```js\nconst saved = true;\nconsole.log(saved);\n```',
      '| Feature | Status |\n| --- | --- |\n| Round-trip | Passing |'
    ].join('\n\n');

    const testContainer = document.createElement('div');
    testContainer.innerHTML = mdToHtml(sampleMd);
    const resultMd = htmlToMd(testContainer);

    const passed = resultMd === sampleMd;
    if (passed) {
      console.info('[PairDocs Markdown Self-Test] PASS: md -> html -> md round-trip matched exactly.');
    } else {
      console.error('[PairDocs Markdown Self-Test] FAIL:', {
        expected: sampleMd,
        actual: resultMd
      });
    }
    return { ok: passed, expected: sampleMd, actual: resultMd };
  }

  const api = {
    mdToHtml: mdToHtml,
    htmlToMd: htmlToMd,
    sanitizePastedHtml: sanitizePastedHtml,
    runRoundTripSelfTest: runRoundTripSelfTest
  };

  root.PairDocsMarkdown = api;

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  }

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', runRoundTripSelfTest);
    } else {
      runRoundTripSelfTest();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis);
