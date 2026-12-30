# Deploy and Host OpenMAIC on Railway

[![Deploy on Railway](https://railway.com/button.svg)](https://railway.com/deploy/openmaic-server?referralCode=sLjDXb&utm_medium=integration&utm_source=button&utm_campaign=openmaic)

[OpenMAIC](https://github.com/THU-MAIC/OpenMAIC) (Open Multi-Agent Interactive Classroom, from Tsinghua University) turns a topic or a PDF into an AI classroom: an outline, slides, quizzes and interactive pages, an AI teacher who narrates and draws on a whiteboard, and AI classmates you can ask questions and discuss with, like a NotebookLM that teaches. This template builds the pinned OpenMAIC release, runs it on its own Postgres, and puts it behind a generated access code so only you can use it and your model key.

## About Hosting OpenMAIC

- **Locked to you.** OpenMAIC's own `ACCESS_CODE` is generated at deploy and required: every API call without it is refused, so a stranger who finds the address can't open your courses or spend your model key. The template refuses to start without one.
- **Bring your own model key.** Set `OPENROUTER_API_KEY`, `OPENAI_API_KEY`, `ANTHROPIC_API_KEY` or `GOOGLE_API_KEY` and the template writes OpenMAIC's model configuration for you. Or leave them empty and add a provider in the app under **Settings**.
- **Two services.** OpenMAIC (Next.js, with course generation running on the server, so it carries on when you close the tab) and Postgres, which holds courses, chats, generated slides, images and narration. Uploaded documents sit on a volume.
- **A clear page instead of a crash loop.** A missing access code, a model variable that doesn't add up, a database that refuses the password or too little memory gives a page that says what to fix, and the deploy stays up.

## Common Use Cases

- Turning a paper, a textbook chapter or lecture notes (PDF) into a narrated lesson with slides and quizzes
- Self-study on any topic with an AI teacher and classmates you can interrupt and question
- Teachers drafting course material and interactive exercises, then exporting them to PowerPoint or HTML
- A private, self-hosted alternative to hosted AI tutors, paying only for the model tokens you use

## Dependencies for OpenMAIC Hosting

- Postgres (included)
- A key for a model provider: OpenRouter, OpenAI (or any OpenAI-compatible server), Anthropic, Google Gemini or DeepSeek

### Deployment Dependencies

- [OpenMAIC on GitHub](https://github.com/THU-MAIC/OpenMAIC)
- [OpenMAIC configuration reference](https://github.com/THU-MAIC/OpenMAIC/blob/main/packages/docs/content/docs/configuration.mdx)
- [OpenRouter API keys](https://openrouter.ai/keys)
- [Template source on GitHub](https://github.com/two-workspaces/openmaic)

### Implementation Details

**Sign in.** Wait for the first deploy (Railway builds OpenMAIC from source the first time, about 6 minutes; later redeploys take seconds), open the OpenMAIC service's domain and enter the `ACCESS_CODE` from its **Variables** tab. Your browser stays signed in for 7 days. To lock everyone out, change `ACCESS_CODE` and redeploy.

**Models.** With `OPENROUTER_API_KEY` set, the default model is `deepseek/deepseek-v4-flash` (cheap and good at slides); the model picker also offers DeepSeek V4 Pro, Gemini 3.5 Flash, GPT-5.4 mini and Claude Sonnet 4.6. With another key, the defaults are `gpt-5.4-mini` (OpenAI), `claude-sonnet-4-6` (Anthropic), `gemini-3.5-flash` (Google) or `deepseek-flash` (DeepSeek). Choose the default yourself with `LLM_MODEL=provider:model`, e.g. `openrouter:google/gemini-3.5-flash`, and the list the picker offers with `OPENROUTER_MODELS`, `OPENAI_MODELS`, `ANTHROPIC_MODELS`, `GOOGLE_MODELS` or `DEEPSEEK_MODELS` (comma-separated). `DEEPSEEK_API_KEY` works the same way. For another OpenAI-compatible server set `OPENAI_BASE_URL` and `OPENAI_MODELS` next to `OPENAI_API_KEY`. For anything else (narration voices, image or video generation, web search, document parsing, several slots), either add services in the app under **Settings > Model Services**, where keys are stored encrypted with `OPENMAIC_SECRET_KEY`, or put a whole [`openmaic.yml`](https://github.com/THU-MAIC/OpenMAIC/blob/main/openmaic.example.yml) into the `OPENMAIC_CONFIG_YAML` variable, which then replaces the generated one (reference keys as `${VAR}` and set them as variables).

**Narration, images and video.** Slides, quizzes, the teacher's script and the classroom chat need only the chat model above. Spoken narration needs a text-to-speech service (OpenAI, ElevenLabs, MiniMax, Azure, Gemini and others, under **Settings > Model Services**), or uses your browser's own voices. OpenAI retires its three current narration models on January 6, 2027, so pick another provider if you use them. AI-generated images and video need an image or video provider; without one, courses use none.

**One library.** `OWNER_SINGLE_USER=true` gives everyone who has the access code the same course library, as in OpenMAIC's own Docker setup. Set it to `false` for one library per browser.

**Not included.** The experimental workbench (agent runtime) is off, as in upstream's default build. **Video export:** OpenMAIC's MP4 export runs in a separate render service with Chromium and FFmpeg that upstream sizes at 4 to 8 GB of memory and that needs network privileges Railway containers don't have, so it isn't included. Courses export to PowerPoint and HTML from the classroom menu.

**Memory.** Measured on Railway while generating a 5-scene course with 12 other clients reading at the same time (4,956 requests, all answered): OpenMAIC sits at about 0.25 GB at rest and peaked at 0.37 GB, Postgres at 0.1 to 0.16 GB. Both fit the 0.5 GB per-service limit of Railway's Free plan, and a first deploy under that limit works. Two always-on services of this size come to about $4 a month of Railway usage; the model tokens are billed by your provider (with DeepSeek V4 Flash on OpenRouter, five test courses of 3 to 7 scenes cost under $0.07 together). The Node heap follows the service's memory limit (261 MB at 0.5 GB, 524 MB at 1 GB, at most 2 GB; `OPENMAIC_HEAP_MB` sets it yourself). Below 400 MB the service shows a page asking for more memory instead of starting; give it 1 GB if several people generate courses at once. Courses are small (two courses of 11 scenes in all took 10 MB of Postgres), but generated images and narration audio are stored in Postgres too, and the Free plan's volumes hold 0.5 GB.

**Upgrades.** The template pins an OpenMAIC release and builds it from that release's source. Each new release is tested and pushed to the template's repository, and Railway offers it to your deploys as an update; OpenMAIC upgrades its Postgres tables on the next start. Courses made on 1.6 open unchanged on 1.7. 1.7.1 limits how large a model provider's answer may grow in memory, so take that update. From 1.7, scripts that call the API with their own provider key or base URL in the request get HTTP 400: set the provider in Variables or in the app instead.

## Why Deploy OpenMAIC on Railway?

Railway is a singular platform to deploy your infrastructure stack. Railway will host your infrastructure so you don't have to deal with configuration, while allowing you to vertically and horizontally scale it.

By deploying OpenMAIC on Railway, you are one step closer to supporting a complete full-stack application with minimal burden. Host your servers, databases, AI agents, and more on Railway.

---

This is an independent community template, not affiliated with or endorsed by THU-MAIC or Tsinghua University. OpenMAIC is licensed under MIT; the template's own files are MIT too.
