// The renderer is the one part of the tab that can be tested without Orca: pure string in, HTML out.
//   cd orca-vibe-chat && bun test dev/
import { describe, expect, test } from 'bun:test'
import { renderMarkdown } from '../src/markdown'

describe('renderMarkdown', () => {
  test('keeps a paragraph as a paragraph', () => {
    expect(renderMarkdown('Four files here.')).toBe('<p>Four files here.</p>')
  })

  test('fences code without eating the language', () => {
    const html = renderMarkdown('Run:\n\n```sh\nls -1\n```\n')
    expect(html).toContain('<pre class="code" data-lang="sh"><code>ls -1</code></pre>')
    expect(html.startsWith('<p>Run:</p>')).toBe(true)
  })

  test('formats inline code, bold and italics', () => {
    expect(renderMarkdown('a `b` **c** *d*')).toBe(
      '<p>a <code>b</code> <strong>c</strong> <em>d</em></p>'
    )
  })

  test('turns bullets and numbers into lists', () => {
    expect(renderMarkdown('- one\n- two')).toBe('<ul>\n<li>one</li>\n<li>two</li>\n</ul>')
    expect(renderMarkdown('1. one\n2. two')).toBe('<ol>\n<li>one</li>\n<li>two</li>\n</ol>')
  })

  test('demotes headings so they stay inside the transcript', () => {
    expect(renderMarkdown('# Title')).toBe('<h3>Title</h3>')
    expect(renderMarkdown('### Deep')).toBe('<h5>Deep</h5>')
  })

  test('escapes HTML and keeps a link text without its URL', () => {
    const html = renderMarkdown('<img src=x onerror="alert(1)"> see [the docs](https://example.com)')
    expect(html).not.toContain('<img')
    expect(html).toContain('&lt;img src=x onerror=&quot;alert(1)&quot;&gt;')
    expect(html).toContain('see the docs')
    expect(html).not.toContain('example.com')
  })

  test('leaves an unterminated fence as code, not as markup', () => {
    expect(renderMarkdown('```\nstill typing')).toBe(
      '<pre class="code"><code>still typing</code></pre>'
    )
  })
})
