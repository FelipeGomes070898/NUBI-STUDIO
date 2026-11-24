import fs from "node:fs";
import path from "node:path";
import { ffmpeg, findFont, wrap } from "./render";

/** 3 variações de miniatura 1280×720 (JPEG ≤ 2 MB, limite do YouTube). */
export async function makeThumbnails(o: { dir: string; bg: string; text: string; accent: string }): Promise<string[]> {
  const font = findFont(true); const text = o.text.toUpperCase().trim();
  const outs: string[] = [];
  const common = "scale=1280:720:force_original_aspect_ratio=increase,crop=1280:720,eq=contrast=1.15:saturation=1.25";
  const acc = o.accent.replace("#", "0x");
  const variants = [
    { wrapAt: 13, vf: `${common},drawbox=x=0:y=0:w=720:h=720:color=black@0.5:t=fill,drawbox=x=60:y=60:w=14:h=600:color=${acc}:t=fill`, pos: "x=110:y=(h-text_h)/2", size: 100, box: "" },
    { wrapAt: 22, vf: `${common},drawbox=x=0:y=430:w=1280:h=290:color=black@0.65:t=fill,drawbox=x=0:y=424:w=1280:h=8:color=${acc}:t=fill`, pos: "x=70:y=450+(250-text_h)/2", size: 84, box: "" },
    { wrapAt: 16, vf: `${common},vignette=PI/4`, pos: "x=(w-text_w)/2:y=(h-text_h)/2", size: 108, box: ":box=1:boxcolor=black@0.55:boxborderw=28" },
  ];
  for (let i = 0; i < variants.length; i++) {
    const v = variants[i]; const tf = path.join(o.dir, `thumb_${i}.txt`); fs.writeFileSync(tf, wrap(text, v.wrapAt));
    const out = path.join(o.dir, `thumb_${i + 1}.jpg`);
    for (const q of [3, 6, 10]) {
      await ffmpeg(["-i", o.bg, "-vf", `${v.vf},drawtext=fontfile=${font}:textfile=thumb_${i}.txt:fontsize=${v.size}:fontcolor=white:borderw=4:bordercolor=black@0.8:${v.pos}${v.box}:line_spacing=10`,
        "-frames:v", "1", "-q:v", String(q), out], { cwd: o.dir });
      if (fs.statSync(out).size < 1_900_000) break;
    }
    outs.push(out);
  }
  return outs;
}
