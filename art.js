// Deterministic, locally drawn prints for the library and coverless books.
export function artwork(style, title = '', wide = false) {
  const canvas = document.createElement('canvas');
  const w = (canvas.width = wide ? 1920 : 480);
  const h = (canvas.height = wide ? 490 : 684);
  const ctx = canvas.getContext('2d');
  let seed = 41;
  function rand() {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  }
  function disk(x, y, r, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fill();
  }
  function shape(points, color) {
    ctx.fillStyle = color;
    ctx.beginPath();
    for (const [x, y] of points) ctx.lineTo(x, y);
    ctx.closePath();
    ctx.fill();
  }
  function ground(color) {
    ctx.fillStyle = color;
    ctx.fillRect(0, 0, w, h);
  }
  if (style === 0 || wide) {
    const sky = ctx.createLinearGradient(0, 0, 0, h);
    sky.addColorStop(0, '#83b1a2');
    sky.addColorStop(0.58, '#ffdea4');
    sky.addColorStop(1, '#ed966c');
    ground(sky);
    disk(w * 0.32, h * 0.43, wide ? 92 : 76, '#fff2c7');
    for (let i = 0; i < 42; i++) {
      const x = rand() * w,
        y = rand() * h * 0.56;
      ctx.fillStyle = '#ffedcd35';
      ctx.fillRect(x, y, rand() * 215, 1 + rand() * 3);
    }
    function pine(x, y, size, color) {
      const edge = [];
      for (let j = 1; j <= 16; j++) {
        const r = ((size * j) / 115) * (0.45 + rand() * 0.65);
        edge.push([x - r * 0.36, y - size + (size * j) / 20], [x - r, y - size + (size * (j + 1.6)) / 20]);
      }
      shape([[x, y - size], ...edge, [x, y], ...edge.reverse().map(([a, b]) => [2 * x - a, b])], color);
    }
    const colors = ['#d0b886', '#8eaa8b', '#568b7b', '#306858', '#194f46', '#103b36'];
    colors.forEach((color, i) => {
      const points = [];
      let noise = 0;
      for (let x = 0; x <= w; x += 2) {
        noise = noise * 0.92 + rand() * 6 - 3;
        const u = x / w;
        const base = wide ? 0.41 : 0.52;
        const y =
          h *
            (base +
              i * 0.084 +
              Math.sin(11 * u + 1.1 * i) * 0.085 +
              Math.sin(23 * u - i) * 0.036 +
              Math.sin(48 * u) * 0.011 -
              Math.abs(u - 0.31) * 0.17) +
          noise;
        points.push([x, y]);
        if (i > 1 && rand() < 0.36) pine(x, y + 5, (i - 1) * rand() * 13 + 10, color);
      }
      shape([...points, [w, h], [0, h]], color);
    });
    for (let i = 0; i < 18; i++) pine(rand() * w * 0.18, h + 24, 80 + rand() * h * 0.64, '#092e29');
    for (let i = 0; i < 6; i++) {
      const x = w * (0.24 + rand() * 0.25),
        y = h * (0.23 + rand() * 0.16);
      shape(
        [
          [x - 12, y - 4],
          [x, y],
          [x + 10, y - 7],
          [x, y + 3],
        ],
        '#28524b',
      );
    }
    if (wide) {
      const shade = ctx.createLinearGradient(0, 0, w, 0);
      shade.addColorStop(0.28, '#0c393100');
      shade.addColorStop(0.7, '#123f39ed');
      shade.addColorStop(1, '#0e3834');
      ground(shade);
    } else {
      const shade = ctx.createLinearGradient(0, 0, 0, 260);
      shade.addColorStop(0, '#123830ed');
      shade.addColorStop(1, '#12383000');
      ground(shade);
    }
  } else if (style === 1) {
    ground('#f4dbae');
    disk(331, 310, 95, '#d4673d');
    for (let i = 0; i < 3; i++) {
      const x = 85 + 165 * i,
        y = 360 + i * 58;
      ctx.fillStyle = ['#a94224', '#cf6938', '#ec9b5b'][i];
      ctx.fillRect(x - 98, y, 183, 400);
      disk(x - 7, y, 91.5, ctx.fillStyle);
      ctx.fillStyle = '#642e28';
      ctx.fillRect(x - 65, y + 36, 116, 360);
      disk(x - 7, y + 36, 58, ctx.fillStyle);
      shape(
        [
          [x - 65, y + 105],
          [x + 51, y + 47],
          [x + 51, h],
          [x - 65, h],
        ],
        '#efbd85',
      );
    }
    for (let i = 0; i < 10; i++)
      shape(
        [
          [0, 540 + i * 15],
          [480, 640 + i * 15],
          [480, 710],
          [0, 710],
        ],
        i % 2 ? '#8a3927' : '#ce683e',
      );
  } else if (style === 2) {
    ground('#172441');
    for (let i = 0; i < 370; i++) disk(rand() * w, rand() * h, rand() * 1.7, '#fff1c8');
    for (let i = 1; i < 8; i++) {
      ctx.strokeStyle = '#e7c283aa';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.ellipse(255, 450, i * 50, i * 18, -0.64, 0, 2 * Math.PI);
      ctx.stroke();
    }
    disk(245, 450, 78, '#ebb96d');
    disk(268, 429, 68, '#283554');
    disk(110, 510, 17, '#ac6456');
    disk(370, 270, 11, '#efd29a');
  } else {
    ground('#e6dfc7');
    disk(261, 368, 132, '#ed7951');
    for (let i = 0; i < 34; i++) {
      const row = [];
      for (let x = 0; x <= w; x += 3)
        row.push([
          x,
          346 + i * 12 + Math.sin(x * 0.014 + i * 0.17) * 31 + Math.sin(x * 0.032 - i * 0.11) * 15,
        ]);
      shape([...row, [w, h], [0, h]], i % 3 === 0 ? '#f2dbaf' : i < 14 ? '#327980' : '#0e4654');
    }
  }
  const pixels = ctx.getImageData(0, 0, w, h);
  for (let i = 0; i < pixels.data.length; i += 4) {
    const grain = (rand() - 0.5) * 23;
    for (let c = 0; c < 3; c++) pixels.data[i + c] += grain;
  }
  ctx.putImageData(pixels, 0, 0);
  if (!wide) {
    ctx.fillStyle = ['#fff5d5', '#722e21', '#fde5ac', '#15404a'][style];
    ctx.textAlign = 'center';
    ctx.font = style === 3 ? 'italic 74px Georgia' : '750 54px Vazir';
    ctx.fillText(title.slice(0, 32), w / 2, 120, 420);
    ctx.font = '20px Georgia';
    ctx.fillText('L U M A', w / 2, 176);
  }
  return canvas.toDataURL('image/jpeg', 0.91);
}
