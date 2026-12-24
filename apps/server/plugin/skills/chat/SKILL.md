---
name: chat
description: Visualize images, videos, audio, live HTML pages, Markdown files, SVG images and Mermaid diagrams in the chat. Use when a reply includes a screenshot, image, video, audio file, HTML page, Markdown file, SVG image or Mermaid diagram.
---

## Images, videos, audio, HTML and Markdown

Offsite renders a Markdown image inline when its path points to an existing file:

```markdown
![Alt text](/absolute/path/to/file.png)
![Alt text](./relative/path/to/file.png)
![Page Title](C:/absolute/path/to/file.html)
```

- Never use `file://` URLs. They do not render.
- Start the path with `/` for an absolute path, a drive letter like `C:/` for an absolute path on Windows, or `./` for a path relative to the project root. Other paths do not render.
- On Windows, use forward slashes and the real drive letter: `C:/Users/name/file.png`. Do not use backslashes, because Markdown removes the one before characters like `.` and `_`. Do not use `/c/Users/name/file.png`.
- Wrap a path that contains spaces in angle brackets: `![Alt text](</absolute/path with spaces/file.png>)`.
- Supported formats: PNG, JPEG, GIF, WebP and SVG images; MP4, WebM and MOV videos; MP3, WAV, OGG, M4A, AAC and FLAC audio; PDF documents. Videos and audio use the same syntax and render as players, and PDFs render as scrollable documents.
- HTML files use the same syntax and render as live, interactive pages: `![Page title](./page.html)`.
- Markdown files (`.md`, `.markdown`) use the same syntax and render as formatted documents: `![Report](./report.md)`.

## Guidelines

- Write a short label in the message text directly above each file, saying what it shows. Each file needs its own label, even when several files sit under one heading.
- Do not show a file from a temporary folder like `/tmp`, and do not delete, move or rename a file after you show it. Offsite loads it from its path, so it stops rendering once the file is gone.
- **Image**: When you make an image:
  - For a before and after, put both side by side in one image, zoomed in on the area that is the focus.
  - When it combines several versions, such as before and after or variants, write a label on the image above each version that names exactly what it shows, like "Before", "After" or the variant's name.
- **HTML**: Put the page's CSS and JavaScript inside the file, because relative files next to it do not load.
- **Markdown**: Inside the Markdown file, start each image path with `./` to load it from the file's own folder. A Markdown file embedded in another Markdown file does not render.
- **Mermaid**: Offsite renders a fenced code block with the `mermaid` language as a diagram.
- **SVG**: Offsite renders a fenced code block with the `svg` language as an image when it holds a single `<svg>` element. It removes scripts, links, external images and `<style>` tags, so set colors and fonts as attributes on each shape, like `fill="#22c55e"`.

## Common mistakes

- `![Alt text](folder/file.png)` does not render. Use `./folder/file.png`.
- `![Alt text](.folder/file.png)` does not render. Use `./.folder/file.png`.
- `![Alt text](file:///absolute/path/file.png)` does not render. Use `/absolute/path/file.png`.
- `![Alt text](C:\Users\name\file.png)` breaks. Use `C:/Users/name/file.png`.
- `![Alt text](/c/Users/name/file.png)` does not render. Use `C:/Users/name/file.png`.
- `![Alt text](/path with spaces/file.png)` does not render. Use `</path with spaces/file.png>`.
