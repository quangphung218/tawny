# Writing style for the docs

This page gives the rules for the Tawny docs. It is for everyone who writes or changes a README, a guide, or a reference page.

The rules come from two sources:

- [ASD-STE100 Simplified Technical English](https://www.asd-ste100.org/) (STE) controls the sentence.
- The [Google developer documentation style guide](https://developers.google.com/style) controls the page.

If the two sources disagree, STE wins for procedures and warnings. Google wins for page structure, links, code, and headings.

## Words

- Use one term for one concept on the whole page. For example, do not write "workspace" in one place and "project folder" in another.
- Use simple words: `use`, not `utilize`; `start`, not `initiate`; `make sure`, not `ensure that`.
- Use verbs, not nouns made from verbs. Write "Install the app", not "Perform the installation of the app".
- Write technical names exactly as they appear. Put commands, paths, flags, and values in `code font`. Put UI labels in **bold**.
- Do not use more than 3 nouns in a row.
- Do not write "simply", "just", "easy", "please", "e.g.", "i.e.", or "etc.".
- Do not use metaphors for a technical state. Describe the real state.

## Sentences

- An instruction has a maximum of **20 words**. A description has a maximum of **25 words**.
- Write one instruction in each sentence.
- Start an instruction with a verb: "Run `npm test`." Do not write "You should run…".
- Put the condition first: "If the build fails, run `npm run build` again."
- Use the active voice and the simple present tense.
- Keep a paragraph to one topic and a maximum of 6 sentences.

## Pages

- Start each page with 1–2 sentences: what the page helps you do, and who it is for.
- Put the prerequisites in a "Before you begin" section before the steps.
- Write a procedure as a numbered list. One step is one action.
- Write a warning with the command first and the reason after: "Do not run `npm run extract:prototype`. It overwrites the CSS files in `src/styles/`."
- Write headings in sentence case. Start a task heading with a verb ("Install the app").
- Use descriptive link text, not "click here".
- Address the reader as "you". Do not use "we".

## Vietnamese pages

STE has no Vietnamese standard. Vietnamese pages keep the same intent:

- Câu hướng dẫn tối đa 20 tiếng, câu mô tả tối đa 25 tiếng. Không tính code.
- Câu hướng dẫn bắt đầu bằng động từ, ví dụ "Chạy `npm test`".
- Điều kiện đặt trước, ví dụ "Nếu build lỗi, chạy lại `npm run build`".
- Cảnh báo: lệnh trước, lý do sau.
- Bỏ từ thừa: "việc", "sự", "tiến hành", "thực hiện", "một cách".
- Giữ nguyên thuật ngữ tiếng Anh như `commit`, `build`, `worker`.

## Check long sentences

Run the checker on each file that you changed:

```bash
python3 scripts/check-doc-sentences.py README.md docs/user-guide.md
```

The script prints each sentence over 25 words and exits with code 1. It skips code, tables, headings, and HTML. To check instructions, set the limit to 20 words:

```bash
python3 scripts/check-doc-sentences.py --max 20 docs/user-guide.md
```

A description can have 21 to 25 words. If a sentence cannot be split, explain why in the pull request.
