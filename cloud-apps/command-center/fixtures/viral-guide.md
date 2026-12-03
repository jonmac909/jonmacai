# Find out why a video went viral with Claude Code

Give Claude Code a video link. It pulls the video, measures the cuts, grabs a frame from every shot, scores the hook, maps the pacing and writes why it worked.

## How to run it

1. Open Claude Code in an empty folder.
2. Paste the prompt below and put your video link on the first line.
3. If it asks to install a tool, read what it is and say yes if you're happy with it.

## The prompt

```
Break down why this video went viral: PASTE_LINK

1. Download the video into this folder with yt-dlp. If yt-dlp or ffmpeg is missing, ask me before you install it.
2. Find every hard cut with ffmpeg scene detection. Tell me the number of cuts, the typical (median) shot length and the cuts per minute.
3. Save one frame from every shot, put them on a contact sheet and look at it.
4. Look closely at the first 10 seconds. Score the hook out of 10 and be honest about why.
5. Compare the cuts per minute in the first, middle and last third.
6. Write three reasons it worked and three things I can use in my own video.

Only say what you can see or measure. If you did not check something, say so.
```

## What I got on Gangnam Style

120 hard cuts, a typical shot of 1.5 seconds and a 6 out of 10 for the hook. Your numbers can differ a bit depending on how the cuts are detected.

Join my community to get my skills, prompts, templates and more
