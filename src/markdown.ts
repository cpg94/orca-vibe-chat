// A deliberately small Markdown renderer: Vibe answers in Markdown and the editor frame cannot
// import a library (no network, no node_modules), so handle what answers actually contain —
// code fences, inline code, bold, italics, headings, lists, links — and escape everything else.

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;'
}

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => ESCAPES[character] ?? character)
}

function inline(text: string): string {
  let html = escapeHtml(text)
  html = html.replace(/`([^`\n]+)`/g, '<code>$1</code>')
  html = html.replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>')
  html = html.replace(/(^|[\s(])\*([^*\n]+)\*(?=[\s).,;:!?]|$)/g, '$1<em>$2</em>')
  // A link keeps its text and drops the URL: the frame cannot open one anyway.
  html = html.replace(/\[([^\]\n]+)\]\((?:https?:\/\/|\/)[^\s)]*\)/g, '$1')
  return html
}

const FENCE = /^\s*```(\w*)\s*$/
const BULLET = /^\s*[-*+]\s+(.*)$/
const NUMBERED = /^\s*\d+[.)]\s+(.*)$/
const HEADING = /^\s*(#{1,6})\s+(.*)$/

/** Turns Vibe's Markdown into HTML that is safe to put in innerHTML. */
export function renderMarkdown(source: string): string {
  const lines = source.replace(/\r\n/g, '\n').split('\n')
  const out: string[] = []
  let list: 'ul' | 'ol' | null = null
  let paragraph: string[] = []

  const flushParagraph = (): void => {
    if (paragraph.length === 0) return
    out.push(`<p>${inline(paragraph.join(' '))}</p>`)
    paragraph = []
  }
  const flushList = (): void => {
    if (!list) return
    out.push(`</${list}>`)
    list = null
  }
  const flush = (): void => {
    flushParagraph()
    flushList()
  }

  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]

    const fence = line.match(FENCE)
    if (fence) {
      flush()
      const language = fence[1]
      const body: string[] = []
      index += 1
      while (index < lines.length && !FENCE.test(lines[index])) {
        body.push(lines[index])
        index += 1
      }
      const attribute = language ? ` data-lang="${escapeHtml(language)}"` : ''
      out.push(`<pre class="code"${attribute}><code>${escapeHtml(body.join('\n'))}</code></pre>`)
      continue
    }

    if (line.trim() === '') {
      flush()
      continue
    }

    const heading = line.match(HEADING)
    if (heading) {
      flush()
      const level = Math.min(heading[1].length + 2, 6)
      out.push(`<h${level}>${inline(heading[2])}</h${level}>`)
      continue
    }

    const bullet = line.match(BULLET)
    if (bullet) {
      flushParagraph()
      if (list !== 'ul') {
        flushList()
        out.push('<ul>')
        list = 'ul'
      }
      out.push(`<li>${inline(bullet[1])}</li>`)
      continue
    }

    const numbered = line.match(NUMBERED)
    if (numbered) {
      flushParagraph()
      if (list !== 'ol') {
        flushList()
        out.push('<ol>')
        list = 'ol'
      }
      out.push(`<li>${inline(numbered[1])}</li>`)
      continue
    }

    flushList()
    paragraph.push(line.trim())
  }

  flush()
  return out.join('\n')
}
