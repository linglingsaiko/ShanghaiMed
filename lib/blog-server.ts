import fs from 'fs'
import path from 'path'
import matter from 'gray-matter'
import type { BlogPost, BlogQueryParams } from './types'
import { 
  categories, 
  getCategories, 
  getCategoryBySlug, 
  getRelatedPosts as getRelatedPostsShared,
  getNextPost as getNextPostShared,
  getPreviousPost as getPreviousPostShared,
  getAllTags as getAllTagsShared,
  calculateReadingTime,
  renderMarkdown 
} from './blog-shared'

export { 
  categories, 
  getCategories, 
  getCategoryBySlug, 
  calculateReadingTime,
  renderMarkdown 
}

const postsDirectory = path.join(process.cwd(), 'content', 'blog')

/**
 * 判断一行是否为 GFM 管道表格分隔行，如 | --- | :---: | --- |
 */
function isPipeTableSeparator(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return false
  const cells = trimmed.slice(1, -1).split('|')
  return cells.every(c => /^[\s:\-]+$/.test(c))
}

/**
 * 判断一行是否为管道表格内容行（以 | 开头和结尾，至少含 2 个 |）
 */
function isPipeTableRow(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.startsWith('|') || !trimmed.endsWith('|')) return false
  return (trimmed.match(/\|/g) || []).length >= 3
}

function renderMarkdownToHtml(content: string): string {
  let html = content
  
  // 代码块 (必须先处理，避免内部被其他规则污染)
  html = html.replace(/```(\w*)\n([\s\S]*?)```/g, '<pre><code class="language-$1">$2</code></pre>')
  
  // ─ Tab 分隔表格处理 ──
  let lines = html.split('\n')
  let result: string[] = []
  let i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (line.includes('\t') && (line.match(/\t/g) || []).length >= 2) {
      const tableLines: string[] = []
      while (i < lines.length && lines[i].includes('\t') && (lines[i].match(/\t/g) || []).length >= 2) {
        tableLines.push(lines[i])
        i++
      }
      let tableHtml = '<table><thead><tr>'
      const headers = tableLines[0].split('\t')
      headers.forEach(h => { tableHtml += `<th>${h.trim()}</th>` })
      tableHtml += '</tr></thead><tbody>'
      for (let j = 1; j < tableLines.length; j++) {
        const cells = tableLines[j].split('\t')
        tableHtml += '<tr>'
        cells.forEach(c => { tableHtml += `<td>${c.trim()}</td>` })
        tableHtml += '</tr>'
      }
      tableHtml += '</tbody></table>'
      result.push(tableHtml)
    } else {
      result.push(line)
      i++
    }
  }
  html = result.join('\n')
  
  // ── GFM 管道表格处理（| Header | Header | / | --- | --- | / | Cell | Cell |） ──
  lines = html.split('\n')
  result = []
  i = 0
  while (i < lines.length) {
    const line = lines[i]
    if (isPipeTableRow(line) && i + 1 < lines.length && isPipeTableSeparator(lines[i + 1])) {
      const tableLines: string[] = []
      // 收集表头 + 分隔行 + 所有数据行
      while (i < lines.length && isPipeTableRow(lines[i])) {
        tableLines.push(lines[i])
        i++
      }
      // tableLines[0] = 表头, tableLines[1] = 分隔行, [2..] = 数据
      let tableHtml = '<table><thead><tr>'
      const headers = tableLines[0].split('|').filter(c => c.trim() !== '')
      headers.forEach(h => { tableHtml += `<th>${h.trim()}</th>` })
      tableHtml += '</tr></thead><tbody>'
      for (let j = 2; j < tableLines.length; j++) {
        const cells = tableLines[j].split('|').filter(c => c.trim() !== '')
        tableHtml += '<tr>'
        cells.forEach(c => { tableHtml += `<td>${c.trim()}</td>` })
        tableHtml += '</tr>'
      }
      tableHtml += '</tbody></table>'
      result.push(tableHtml)
    } else {
      result.push(line)
      i++
    }
  }
  html = result.join('\n')
  
  // 行内代码
  html = html.replace(/`([^`]+)`/g, '<code>$1</code>')
  
  // 标题 (h2-h6，博客正文通常不用h1)
  html = html.replace(/^######\s+(.+)$/gm, '<h6>$1</h6>')
  html = html.replace(/^#####\s+(.+)$/gm, '<h5>$1</h5>')
  html = html.replace(/^####\s+(.+)$/gm, '<h4>$1</h4>')
  html = html.replace(/^###\s+(.+)$/gm, '<h3>$1</h3>')
  html = html.replace(/^##\s+(.+)$/gm, '<h2>$1</h2>')
  html = html.replace(/^#\s+(.+)$/gm, '<h1>$1</h1>')

  // 为 h2/h3 注入顺序化 id（日文标题无法可靠转写为 ASCII slug，用序号保证 TOC 可跳转）
  let headingIndex = 0
  html = html.replace(/<h([23])>([\s\S]*?)<\/h[23]>/g, (match, level, inner) => {
    headingIndex += 1
    return `<h${level} id="section-${headingIndex}">${inner}</h${level}>`
  })
  
  // 引用块
  html = html.replace(/^>\s+(.+)$/gm, '<blockquote>$1</blockquote>')
  // 合并连续blockquote
  html = html.replace(/<\/blockquote>\n<blockquote>/g, '\n')
  
  // 粗体和斜体
  html = html.replace(/\*\*\*(.+?)\*\*\*/g, '<strong><em>$1</em></strong>')
  html = html.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
  html = html.replace(/\*(.+?)\*/g, '<em>$1</em>')
  
  // 水平线
  html = html.replace(/^---+$/gm, '<hr />')
  
  // 无序列表
  html = html.replace(/^[-*+]\s+(.+)$/gm, '<li>$1</li>')
  html = html.replace(/(<li>.*<\/li>\n?)+/g, (match) => `<ul>${match}</ul>`)
  
  // 有序列表
  html = html.replace(/^\d+\.\s+(.+)$/gm, '<li>$1</li>')
  
  // 链接
  html = html.replace(/\[([^\]]+)\]\(([^)]+)\)/g, '<a href="$2">$1</a>')
  
  // 图片
  html = html.replace(/!\[([^\]]*)\]\(([^)]+)\)/g, '<img src="$2" alt="$1" />')
  
  // 段落：两个换行分隔的文本块
  html = html.replace(/\n\n(?!<)/g, '\n\n<p>')
  html = html.replace(/(?!>)\n\n/g, '</p>\n\n')
  
  // 清理：确保段落标签正确
  html = html.replace(/<p>(<h[1-6]>)/g, '$1')
  html = html.replace(/(<\/h[1-6]>)<\/p>/g, '$1')
  html = html.replace(/<p>(<ul>)/g, '$1')
  html = html.replace(/(<\/ul>)<\/p>/g, '$1')
  html = html.replace(/<p>(<ol>)/g, '$1')
  html = html.replace(/(<\/ol>)<\/p>/g, '$1')
  html = html.replace(/<p>(<pre>)/g, '$1')
  html = html.replace(/(<\/pre>)<\/p>/g, '$1')
  html = html.replace(/<p>(<blockquote>)/g, '$1')
  html = html.replace(/(<\/blockquote>)<\/p>/g, '$1')
  html = html.replace(/<p>(<hr\s*\/?>)/g, '$1')
  html = html.replace(/(<hr\s*\/?>)<\/p>/g, '$1')
  
  // 单个换行 → <br>
  html = html.replace(/(?<!>)\n(?!<)/g, '<br />\n')
  
  return html
}

// Localized override (slug.{lang}.md) — loads the localized copy if the file exists
function applyLangOverride(post: BlogPost, id: string, lang: string): BlogPost {
  const langPath = path.join(postsDirectory, `${id}.${lang}.md`)
  try {
    if (!fs.existsSync(langPath)) return post
    const langContents = fs.readFileSync(langPath, 'utf8')
    const langMatter = matter(langContents)
    return {
      ...post,
      title: langMatter.data.title || post.title,
      excerpt: langMatter.data.excerpt || post.excerpt,
      content: langMatter.content || post.content,
      htmlContent: renderMarkdownToHtml(langMatter.content || ''),
      readingTime: calculateReadingTime(langMatter.content || ''),
      seoTitle: langMatter.data.seoTitle || post.seoTitle,
      metaDescription: langMatter.data.metaDescription || post.metaDescription,
      faq: langMatter.data.faq || post.faq,
    } as BlogPost
  } catch {
    return post
  }
}

export function getSortedPosts(lang?: string): BlogPost[] {
  let fileNames: string[] = []
  try {
    fileNames = fs.readdirSync(postsDirectory)
  } catch {
    return []
  }
  
  const allPostsData = fileNames
    .filter(fileName => fileName.endsWith('.md') && !/\.(ja|ar|ru|mn|ms|id|zh)\.md$/.test(fileName))
    .map(fileName => {
      const id = fileName.replace(/\.md$/, '')
      const fullPath = path.join(postsDirectory, fileName)
      const fileContents = fs.readFileSync(fullPath, 'utf8')
      const matterResult = matter(fileContents)
      
      const readingTime = calculateReadingTime(matterResult.content)
      const htmlContent = renderMarkdownToHtml(matterResult.content || '')
      
      const post = {
        id,
        slug: matterResult.data.slug || id,
        title: matterResult.data.title || '',
        excerpt: matterResult.data.excerpt || '',
        content: matterResult.content || '',
        htmlContent,
        category: matterResult.data.category || 'health-guides',
        tags: matterResult.data.tags || [],
        author: matterResult.data.author || 'ShanghaiMed Team',
        publishDate: matterResult.data.date || new Date().toISOString(),
        featuredImage: matterResult.data.featuredImage || '',
        seoTitle: matterResult.data.seoTitle || matterResult.data.title || '',
        metaDescription: matterResult.data.metaDescription || matterResult.data.excerpt || '',
        keywords: matterResult.data.keywords || [],
        canonicalUrl: matterResult.data.canonicalUrl,
        readingTime,
        status: matterResult.data.status || 'draft',
        scheduledDate: matterResult.data.scheduledDate,
        views: matterResult.data.views || 0,
        featured: matterResult.data.featured || false,
        faq: matterResult.data.faq || [],
      } as BlogPost
      
      return lang && lang !== 'en' ? applyLangOverride(post, id, lang) : post
    })
  
  return allPostsData.sort((a, b) =>
    new Date(b.publishDate).getTime() - new Date(a.publishDate).getTime()
  )
}

export function getPostBySlug(slug: string, lang?: string): BlogPost | undefined {
  const posts = getSortedPosts(lang)
  return posts.find(post => post.slug === slug || post.id === slug)
}

export function getPostsByQuery(params: BlogQueryParams, lang?: string): { posts: BlogPost[]; totalPages: number } {
  let posts = getSortedPosts(lang)
  const page = params.page || 1
  const pageSize = 6
  
  if (params.search) {
    const searchLower = params.search.toLowerCase()
    posts = posts.filter(post => 
      post.title.toLowerCase().includes(searchLower) ||
      post.excerpt.toLowerCase().includes(searchLower) ||
      post.tags.some(tag => tag.toLowerCase().includes(searchLower))
    )
  }
  
  if (params.category) {
    posts = posts.filter(post => post.category === params.category)
  }
  
  if (params.tag) {
    posts = posts.filter(post => post.tags.includes(params.tag!))
  }
  
  const totalPages = Math.ceil(posts.length / pageSize)
  const start = (page - 1) * pageSize
  const paginatedPosts = posts.slice(start, start + pageSize)
  
  return { posts: paginatedPosts, totalPages }
}

export function getPostSlugs(): string[] {
  let fileNames: string[] = []
  try {
    fileNames = fs.readdirSync(postsDirectory)
  } catch {
    return []
  }
  return fileNames
    .filter(fileName => fileName.endsWith('.md') && !/\.(ja|ar|ru|mn|ms|id|zh)\.md$/.test(fileName))
    .map(fileName => fileName.replace(/\.md$/, ''))
}

export function getAvailablePostLocales(slug: string): string[] {
  const basePost = getSortedPosts().find(post => post.slug === slug || post.id === slug)
  if (!basePost) return []
  return ['en', 'ja', 'ar', 'ru', 'mn', 'ms', 'id'].filter(lang =>
    lang === 'en' || fs.existsSync(path.join(postsDirectory, `${basePost.id}.${lang}.md`))
  )
}

export function hasPostLocale(slug: string, lang: string): boolean {
  return getAvailablePostLocales(slug).includes(lang)
}

export function getRelatedPosts(currentPost: BlogPost, limit: number = 3, lang?: string): BlogPost[] {
  const allPosts = getSortedPosts(lang)
  return getRelatedPostsShared(allPosts, currentPost, limit)
}

export function getNextPost(currentPost: BlogPost, lang?: string): BlogPost | undefined {
  const allPosts = getSortedPosts(lang)
  return getNextPostShared(allPosts, currentPost)
}

export function getPreviousPost(currentPost: BlogPost, lang?: string): BlogPost | undefined {
  const allPosts = getSortedPosts(lang)
  return getPreviousPostShared(allPosts, currentPost)
}

export function getAllTags(): string[] {
  const posts = getSortedPosts()
  return getAllTagsShared(posts)
}
