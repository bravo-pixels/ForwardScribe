# README screenshots and demo GIF

These are captured from the app's demo data on the Vite dev server with the Tauri mock, never
from the native app, which would open a real vault. Re-run them when the UI changes, then check
every image before committing.

1. `npm run screenshots` writes `pics/vault-location.png`, `dashboard.png`, `contacts.png`,
   `financial.png` and `export.png`, plus `test-results/screenshots/runbook.pdf` and the
   walkthrough video `test-results/screenshots/demo-gif-demo-walkthrough-chromium/video.webm`.
2. The first page of the PDF runbook, as an image:

   ```bash
   qlmanage -t -s 1700 -o test-results/screenshots test-results/screenshots/runbook.pdf
   cp test-results/screenshots/runbook.pdf.png pics/runbook.png
   ```

3. The GIF (needs `ffmpeg`, for example from Homebrew):

   ```bash
   ffmpeg -y -i test-results/screenshots/demo-gif-demo-walkthrough-chromium/video.webm \
     -vf "fps=10,scale=960:-1:flags=lanczos,split[a][b];[a]palettegen=max_colors=128:stats_mode=diff[p];[b][p]paletteuse=dither=bayer:bayer_scale=5:diff_mode=rectangle" \
     pics/demo.gif
   ```
