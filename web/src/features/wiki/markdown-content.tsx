// Copyright © 2026 Mochisoft OÜ
// SPDX-License-Identifier: AGPL-3.0-only
// This file is part of Mochi, licensed under the GNU AGPL v3 with the
// Mochi Application Interface Exception - see license.txt and license-exception.md.
import {
  isValidElement,
  type ComponentPropsWithoutRef,
  type ReactNode,
  useCallback,
  useEffect,
  useMemo,
} from 'react'
import { Link, useParams } from '@tanstack/react-router'
import { useLingui } from '@lingui/react/macro'
import {
  CopyButton,
  cn,
  ImageLightbox,
  type LightboxMedia,
  useLightboxHash,
  authenticatedUrl,
  AssetImage,
  isDomainEntityRouting,
  isInShell,
  markdownUrlTransform,
  shellDownload,
} from '@mochi/web'
import { ExternalLink, Hash } from 'lucide-react'
import Markdown, { defaultUrlTransform } from 'react-markdown'
import remarkGfm from 'remark-gfm'
import { useWikiBaseURL } from '@/context/wiki-base-url-context'
import { useWikiMoves } from '@/context/wiki-context'
import {
  classifyWikiLink,
  extractTocHeadings,
  slugifyHeading,
  wikiPagePath,
  type TocHeading,
} from './markdown-content.utils'

// A page is written by anyone with write access to the wiki and can be read
// anonymously, so an externally hosted image would let its author log every
// reader. Images uploaded as attachments are unaffected - they resolve to this
// origin below - and remain the supported way to put a picture on a page.
const urlTransform = markdownUrlTransform(defaultUrlTransform)

function resolveAttachmentUrl(baseURL: string, url: string): string {
  if (url.startsWith('attachments/')) {
    return `${baseURL}${url}`
  }
  if (url.startsWith('-/attachments/')) {
    return `${baseURL}${url.slice(2)}`
  }
  const match = url.match(/\/-\/attachments\/([^/?#]+)(\/thumbnail)?/)
  if (match) {
    return `${baseURL}attachments/${match[1]}${match[2] || ''}`
  }
  return url
}

function getFullSizeUrl(baseURL: string, url: string): string {
  const resolved = resolveAttachmentUrl(baseURL, url)
  return resolved.replace(/\/thumbnail$/, '')
}

// A request from the shell's sandboxed iframe carries neither the Bearer header
// nor cookies, so a same-origin attachment URL carries the asset token as a
// query parameter, or a private wiki's images and files are refused: an image
// hands it to the shell, which fetches with the token in a header, and a link
// hands it to the shell's download. authenticatedUrl leaves external and
// out-of-shell URLs untouched.
function attachmentResourceUrl(baseURL: string, url: string): string {
  return authenticatedUrl(resolveAttachmentUrl(baseURL, url))
}

// The image sources the lightbox may open, in the order they render.
//
// Fenced blocks are skipped and a markdown title is stripped: the old regex
// captured everything between the parentheses, so `![a](x "Caption")` keyed the
// map on a string no rendered `src` ever equals, and `![..](..)` inside a code
// fence added a phantom entry that shifted every later index.
//
// Foreign sources are dropped through the renderer's own transform. The
// renderer blanks them so a page author cannot log a reader's address, and
// building the lightbox from an unfiltered regex handed that fetch straight
// back: the lightbox preloads its neighbours and opens itself from an
// #attachment-N hash.
//
// The alt text admits backslash escapes, as the renderer reads them: an
// attachment named "plan [v2].png" is embedded as `![plan \[v2\].png](...)`,
// and an alt text that stopped at the first `]` left that image out.
function extractImageUrls(
  content: string,
  allowed: (url: string) => boolean
): string[] {
  const urls: string[] = []
  const regex =
    /!\[(?:\\.|[^\\\]])*\]\(\s*(<[^>]*>|[^\s)]+)(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?\s*\)/g
  let fenced = false
  for (const line of content.split('\n')) {
    if (/^\s*(```|~~~)/.test(line)) {
      fenced = !fenced
      continue
    }
    if (fenced) continue
    regex.lastIndex = 0
    let match
    while ((match = regex.exec(line)) !== null) {
      const url = match[1].startsWith('<') ? match[1].slice(1, -1) : match[1]
      if (allowed(url)) urls.push(url)
    }
  }
  return urls
}

function getNodeText(node: ReactNode): string {
  if (node == null || typeof node === 'boolean') {
    return ''
  }
  if (typeof node === 'string' || typeof node === 'number') {
    return String(node)
  }
  if (Array.isArray(node)) {
    return node.map(getNodeText).join('')
  }
  if (isValidElement(node)) {
    return getNodeText((node.props as { children?: ReactNode }).children)
  }
  return ''
}

interface MarkdownContentProps {
  content: string
  className?: string
  missingLinks?: string[]
  toc?: boolean
  onHeadingsChange?: (headings: TocHeading[]) => void
}

export function MarkdownContent({
  content,
  className,
  missingLinks = [],
  toc = false,
  onHeadingsChange,
}: MarkdownContentProps) {
  const { t } = useLingui()
  const { baseURL } = useWikiBaseURL()
  const moves = useWikiMoves()
  const { wikiId } = useParams({ strict: false })
  const headings = useMemo(() => extractTocHeadings(content), [content])
  const currentPathWithQuery =
    typeof window !== 'undefined'
      ? `${window.location.pathname}${window.location.search}`
      : ''

  useEffect(() => {
    if (toc && onHeadingsChange) {
      onHeadingsChange(headings)
    }
  }, [toc, onHeadingsChange, headings])

  // The renderer's transform is the origin policy; asking it keeps the
  // lightbox and the rendered <img> in step by construction.
  const allowed = useCallback(
    (url: string) => urlTransform(url, 'src') !== '',
    []
  )

  const lightboxMedia = useMemo<LightboxMedia[]>(() => {
    const urls = extractImageUrls(content, allowed)
    return urls.map((url, i) => ({
      id: String(i),
      name: url.split('/').pop() || t`Image`,
      url: authenticatedUrl(getFullSizeUrl(baseURL, url)),
      type: 'image' as const,
    }))
  }, [content, baseURL, t, allowed])

  const srcToIndex = useMemo(() => {
    const map = new Map<string, number>()
    const urls = extractImageUrls(content, allowed)
    urls.forEach((url, i) => {
      map.set(resolveAttachmentUrl(baseURL, url), i)
    })
    return map
  }, [content, baseURL, allowed])

  const headingFallbackCounts = new Map<string, number>()
  let headingCursor = 0

  const resolveHeadingId = (level: 2 | 3 | 4, text: string) => {
    for (; headingCursor < headings.length; headingCursor += 1) {
      const candidate = headings[headingCursor]
      if (candidate.level === level) {
        headingCursor += 1
        return candidate.id
      }
    }

    const baseId = slugifyHeading(text)
    const nextCount = (headingFallbackCounts.get(baseId) ?? 0) + 1
    headingFallbackCounts.set(baseId, nextCount)
    return nextCount === 1 ? baseId : `${baseId}-${nextCount}`
  }

  const renderHeading =
    (level: 2 | 3 | 4, classes: string) =>
    ({ children, ...props }: ComponentPropsWithoutRef<'h2'>) => {
      const headingText = getNodeText(children).trim()
      const id = resolveHeadingId(level, headingText)
      const content = (
        <>
          <span>{children}</span>
          <a
            href={
              currentPathWithQuery ? `${currentPathWithQuery}#${id}` : `#${id}`
            }
            className='text-muted-foreground hover:text-foreground ms-2 inline-flex opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100'
            aria-label={t`Link to ${headingText}`}
          >
            <Hash className='size-3.5' />
          </a>
        </>
      )

      if (level === 2) {
        return (
          <h2 id={id} className={classes} {...props}>
            {content}
          </h2>
        )
      }

      if (level === 3) {
        return (
          <h3 id={id} className={classes} {...props}>
            {content}
          </h3>
        )
      }

      return (
        <h4 id={id} className={classes} {...props}>
          {content}
        </h4>
      )
    }

  const { open, currentIndex, openLightbox, closeLightbox, setCurrentIndex } =
    useLightboxHash(lightboxMedia)

  return (
    <>
      <div
        className={cn(
          'text-foreground max-w-none',
          '[&_p]:my-4 [&_p]:leading-7',
          '[&_h2]:scroll-mt-20 [&_h2]:font-semibold [&_h2]:tracking-tight',
          '[&_h3]:scroll-mt-20 [&_h3]:font-semibold [&_h3]:tracking-tight',
          '[&_h4]:scroll-mt-20 [&_h4]:font-semibold [&_h4]:tracking-tight',
          '[&_h2]:mt-10 [&_h2]:mb-3 [&_h2]:text-2xl',
          '[&_h3]:mt-8 [&_h3]:mb-2 [&_h3]:text-xl',
          '[&_h4]:mt-6 [&_h4]:mb-2 [&_h4]:text-lg',
          '[&_a]:text-primary [&_a]:decoration-primary/40 [&_a:hover]:text-primary/85 [&_a]:underline [&_a]:underline-offset-2',
          '[&_ul]:my-4 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:ps-6',
          '[&_ol]:my-4 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:ps-6',
          '[&_li]:my-1',
          '[&_code]:bg-surface-2 [&_code]:rounded [&_code]:px-1.5 [&_code]:py-0.5 [&_code]:text-[0.9em]',
          '[&_pre]:bg-transparent [&_pre]:p-0 [&_pre]:shadow-none',
          '[&_table]:border [&_td]:border [&_th]:border',
          '[&_td]:px-3 [&_td]:py-2 [&_th]:px-3 [&_th]:py-2',
          className
        )}
      >
        <Markdown
          remarkPlugins={[remarkGfm]}
          urlTransform={urlTransform}
          components={{
            // eslint-disable-next-line lingui/no-unlocalized-strings -- Tailwind utility classes
            h2: renderHeading(2, 'group flex items-center'),
            // eslint-disable-next-line lingui/no-unlocalized-strings -- Tailwind utility classes
            h3: renderHeading(3, 'group flex items-center'),
            // eslint-disable-next-line lingui/no-unlocalized-strings -- Tailwind utility classes
            h4: renderHeading(4, 'group flex items-center'),
            ul: ({ children, ...props }) => (
              <ul
                className='marker:text-muted-foreground my-4 space-y-1'
                {...props}
              >
                {children}
              </ul>
            ),
            ol: ({ children, ...props }) => (
              <ol
                className='marker:text-muted-foreground my-4 space-y-1'
                {...props}
              >
                {children}
              </ol>
            ),
            li: ({ children, ...props }) => (
              <li className='ps-1' {...props}>
                {children}
              </li>
            ),
            img: ({ src, alt, node: _, ...props }) => {
              // The map is keyed on the plain resolution, so the lookup is
              // unaffected by whether a token is appended for the fetch.
              const resolvedSrc = src ? resolveAttachmentUrl(baseURL, src) : src
              const index = resolvedSrc
                ? srcToIndex.get(resolvedSrc)
                : undefined
              const fetchableSrc = src
                ? attachmentResourceUrl(baseURL, src)
                : src

              if (index !== undefined) {
                return (
                  <button
                    type='button'
                    onClick={() => openLightbox(index)}
                    className='cursor-pointer border-0 bg-transparent p-0'
                  >
                    <AssetImage src={fetchableSrc} alt={alt} className='m-0' />
                  </button>
                )
              }

              return <AssetImage src={fetchableSrc} alt={alt} {...props} />
            },
            pre: ({ children }) => {
              const codeElement = Array.isArray(children)
                ? children[0]
                : children
              const codeClass = isValidElement(codeElement)
                ? String(
                    (codeElement.props as { className?: string }).className ??
                      ''
                  )
                : ''
              const language =
                codeClass.match(/language-([\w-]+)/i)?.[1] ?? 'text'
              const codeText = getNodeText(
                isValidElement(codeElement)
                  ? (codeElement.props as { children?: ReactNode }).children
                  : children
              ).replace(/\n$/, '')

              return (
                <div className='not-prose bg-surface-1 my-6 overflow-hidden rounded-xl border'>
                  <div className='bg-surface-2 flex items-center justify-between border-b px-3 py-1.5'>
                    <span className='text-muted-foreground font-mono text-[11px] tracking-wide uppercase'>
                      {language}
                    </span>
                    <CopyButton value={codeText} className='size-7' />
                  </div>
                  <pre className='m-0 overflow-x-auto bg-transparent px-4 py-3 text-[13px] leading-6'>
                    {children}
                  </pre>
                </div>
              )
            },
            code: ({ className, children, ...props }) => {
              const codeContent = getNodeText(children)
              const isBlockCode =
                className?.includes('language-') || codeContent.includes('\n')

              if (!isBlockCode) {
                return (
                  <code
                    className={cn(
                      'bg-surface-2 rounded px-1.5 py-0.5',
                      className
                    )}
                    {...props}
                  >
                    {children}
                  </code>
                )
              }

              return (
                <code
                  className={cn(
                    'block min-w-max bg-transparent p-0 font-mono',
                    className
                  )}
                  {...props}
                >
                  {children}
                </code>
              )
            },
            a: ({
              href,
              children,
              target: _,
              node: _node,
              ref: _ref,
              ...props
            }) => {
              if (!href) {
                return <a {...props}>{children}</a>
              }

              const kind = classifyWikiLink(href)

              if (kind === 'attachment') {
                // The link names the file and carries no credential; in the
                // shell's frame, where opening it would put the asset token
                // in the address, a click saves it through the shell instead.
                const resolvedHref = resolveAttachmentUrl(baseURL, href)
                return (
                  <a
                    href={resolvedHref}
                    target='_blank'
                    rel='noopener noreferrer'
                    {...props}
                    onClick={(event) => {
                      if (!isInShell()) return
                      event.preventDefault()
                      void shellDownload(
                        attachmentResourceUrl(baseURL, href),
                        getNodeText(children) ||
                          resolvedHref.split('/').pop() ||
                          ''
                      ) // method-ok: an attachment's address, an asset route
                    }}
                  >
                    {children}
                  </a>
                )
              }
              // classifyWikiLink already answers this. Recomputing it from the
              // scheme prefix treated mailto:, xmpp: and irc: - all of which
              // react-markdown's default transform lets through - as internal,
              // and rendered them as router links to a not-found page.
              // A heading on this page. Handed to the router, it was read as a
              // page path and led to the wiki's home page.
              if (href.startsWith('#')) {
                return (
                  <a href={href} {...props}>
                    {children}
                  </a>
                )
              }
              if (kind !== 'external') {
                // Another page of the wiki. On a domain (docs.mochi-os.org) the
                // wiki is the root and has no segment of its own. A link to a
                // page's name before a schema step moved it goes to the page.
                const pageHref = wikiPagePath(
                  href,
                  isDomainEntityRouting() ? undefined : wikiId,
                  moves
                )
                // Check if this is a link to a non-existent page (Wikipedia-style "red link")
                const cleanHref = href.split('#')[0].split('?')[0] // Remove anchors and query strings
                const isMissing = missingLinks.includes(cleanHref)
                return (
                  <Link
                    to={pageHref}
                    preload={false}
                    {...props}
                    className={cn(
                      'transition-colors',
                      isMissing && 'text-destructive!'
                    )}
                  >
                    {children}
                  </Link>
                )
              }

              return (
                <a
                  href={href}
                  target='_blank'
                  rel='noopener noreferrer'
                  {...props}
                >
                  <span className='inline-flex items-center gap-1'>
                    {children}
                    <ExternalLink className='size-3.5 shrink-0' />
                  </span>
                </a>
              )
            },
          }}
        >
          {content}
        </Markdown>
      </div>

      <ImageLightbox
        images={lightboxMedia}
        currentIndex={currentIndex}
        open={open}
        onOpenChange={(isOpen) => !isOpen && closeLightbox()}
        onIndexChange={setCurrentIndex}
      />
    </>
  )
}
