# Talos built-in avatars: one friendly robot, dressed up as professions and countries.
# Our own static art, so SVG is safe to serve here (user uploads stay raster-only).
import os, json
OUT = os.path.join(os.path.dirname(__file__), '..', 'public', 'avatars')
os.makedirs(OUT, exist_ok=True)
INK = '#1b1f3a'
S = f'stroke="{INK}" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"'
GLOW = '#5cf2ff'

EYES = {
  'round': f'<circle cx="51" cy="63" r="6" fill="{GLOW}"/><circle cx="77" cy="63" r="6" fill="{GLOW}"/><circle cx="53" cy="61" r="2" fill="#fff"/><circle cx="79" cy="61" r="2" fill="#fff"/>',
  'big': f'<circle cx="51" cy="63" r="8" fill="{GLOW}"/><circle cx="77" cy="63" r="8" fill="{GLOW}"/><circle cx="54" cy="60" r="3" fill="#fff"/><circle cx="80" cy="60" r="3" fill="#fff"/>',
  'happy': f'<path d="M45 65q6-8 12 0M71 65q6-8 12 0" fill="none" stroke="{GLOW}" stroke-width="4" stroke-linecap="round"/>',
  'wink': f'<circle cx="51" cy="63" r="6" fill="{GLOW}"/><circle cx="53" cy="61" r="2" fill="#fff"/><path d="M71 64q6-6 12 0" fill="none" stroke="{GLOW}" stroke-width="4" stroke-linecap="round"/>',
  'tired': f'<path d="M45 63a6 6 0 0 0 12 0zM71 63a6 6 0 0 0 12 0z" fill="{GLOW}"/><path d="M44 62h14M70 62h14" stroke="{GLOW}" stroke-width="3" stroke-linecap="round"/>',
  'angry': f'<circle cx="51" cy="65" r="5" fill="{GLOW}"/><circle cx="77" cy="65" r="5" fill="{GLOW}"/><path d="M44 56l13 4M84 56l-13 4" stroke="{GLOW}" stroke-width="3.5" stroke-linecap="round"/>',
  'shades': f'<path d="M41 58h46v4q0 9-9 9h-6q-6 0-8-6q-2 6-8 6h-6q-9 0-9-9z" fill="#05070f" stroke="{GLOW}" stroke-width="1.5"/><path d="M46 61l5 5M74 61l5 5" stroke="#fff" stroke-width="2" opacity=".7"/>',
  'hearts': '<path d="M51 69l-6-6a3.5 3.5 0 0 1 6-4a3.5 3.5 0 0 1 6 4zM77 69l-6-6a3.5 3.5 0 0 1 6-4a3.5 3.5 0 0 1 6 4z" fill="#ff7ad1"/>',
  'dizzy': f'<path d="M47 59l8 8M55 59l-8 8M73 59l8 8M81 59l-8 8" stroke="{GLOW}" stroke-width="3.5" stroke-linecap="round"/>',
  'squint': f'<path d="M45 63h12M71 63h12" stroke="{GLOW}" stroke-width="4" stroke-linecap="round"/>',
}
MOUTH = {
  'smile': f'<path d="M57 74q7 6 14 0" fill="none" stroke="{GLOW}" stroke-width="3" stroke-linecap="round"/>',
  'grin': f'<path d="M54 73h20q-2 8-10 8t-10-8z" fill="{GLOW}"/>',
  'o': f'<circle cx="64" cy="76" r="3.5" fill="none" stroke="{GLOW}" stroke-width="3"/>',
  'flat': f'<path d="M58 76h12" stroke="{GLOW}" stroke-width="3" stroke-linecap="round"/>',
  'smirk': f'<path d="M57 76q8 2 13-3" fill="none" stroke="{GLOW}" stroke-width="3" stroke-linecap="round"/>',
  'tongue': f'<path d="M55 73h18q-1 6-9 6t-9-6z" fill="{GLOW}"/><path d="M61 77h7v3a3.5 3.5 0 0 1-7 0z" fill="#ff7ad1"/>',
  'wavy': f'<path d="M55 76q3-3 6 0t6 0t6 0" fill="none" stroke="{GLOW}" stroke-width="3" stroke-linecap="round"/>',
  'none': '',
}

def bot(slug, label, bg, body='#8f9bb8', eyes='round', mouth='smile', head='#e3e9f7', back='', body_deco='', face='', hat='', front='', antenna=True):
    ant = f'<path d="M64 40V27" {S}/><circle cx="64" cy="24" r="5" fill="#ff7ad1" {S}/>' if antenna else ''
    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128"><title>{label}</title>
<rect width="128" height="128" fill="{bg}"/>{back}
<path d="M28 130v-20q0-14 14-14h44q14 0 14 14v20z" fill="{body}" {S}/>{body_deco}
<rect x="57" y="88" width="14" height="10" fill="#aab4cc" {S}/>
<rect x="23" y="57" width="9" height="18" rx="3" fill="#aab4cc" {S}/><rect x="96" y="57" width="9" height="18" rx="3" fill="#aab4cc" {S}/>
{ant}<rect x="30" y="40" width="68" height="52" rx="16" fill="{head}" {S}/>
<rect x="38" y="49" width="52" height="34" rx="10" fill="#0d1230"/>
{EYES[eyes]}{MOUTH[mouth]}{face}{hat}{front}</svg>'''
    open(os.path.join(OUT, slug + '.svg'), 'w').write(svg)
    return {'id': slug, 'label': label}

MUST = '<path d="M64 76q-6-5-13-1q-4 3-8 0q3 8 11 7q6-1 10-5q4 4 10 5q8 1 11-7q-4 3-8 0q-7-4-13 1z" fill="#6b3b1f" stroke="#3a1f10" stroke-width="1"/>'
STARS = ''.join(f'<circle cx="{x}" cy="{y}" r="1.4" fill="#fff" opacity=".8"/>' for x, y in [(12,14),(30,30),(104,18),(116,40),(10,52),(118,70),(20,90),(108,100)])
B = []
# ---- professions
B.append(bot('chef', 'Chef', '#ffd9c2', body='#ffffff', eyes='happy', mouth='none', face=MUST,
  hat=f'<path d="M42 46V30a12 12 0 0 1 9-19a14 14 0 0 1 26 0a12 12 0 0 1 9 19v16z" fill="#fff" {S}/><path d="M42 38h44" {S}/>',
  body_deco=f'<path d="M50 96l14 12 14-12" fill="#e5484d" {S}/><circle cx="56" cy="116" r="2.5" fill="{INK}"/><circle cx="72" cy="116" r="2.5" fill="{INK}"/>', antenna=False))
B.append(bot('doctor', 'Doctor', '#c9f3ec', body='#ffffff', eyes='round', mouth='smile',
  hat=f'<path d="M32 46q32-14 64 0" fill="none" stroke="#5a6680" stroke-width="5"/><circle cx="64" cy="37" r="10" fill="#dfe8f5" {S}/><circle cx="64" cy="37" r="4" fill="#fff"/>',
  body_deco=f'<path d="M44 98q-2 18 10 22M84 98q2 18-10 22" fill="none" stroke="#5a6680" stroke-width="3"/><circle cx="64" cy="120" r="5" fill="#aab4cc" {S}/><path d="M54 120q5 4 10 0M74 120q-5 4-10 0" fill="none" stroke="#5a6680" stroke-width="3"/><path d="M84 106h8M88 102v8" stroke="#e5484d" stroke-width="3"/>', antenna=False))
B.append(bot('astronaut', 'Astronaut', '#14183a', body='#f2f4fa', eyes='big', mouth='o', back=STARS,
  front=f'<circle cx="64" cy="64" r="44" fill="#9fe8ff" fill-opacity=".14" stroke="#fff" stroke-width="4"/><path d="M38 40q10-12 26-14" fill="none" stroke="#fff" stroke-width="4" stroke-linecap="round" opacity=".7"/>',
  body_deco='<rect x="78" y="106" width="12" height="8" fill="#e5484d"/><rect x="78" y="106" width="5" height="4" fill="#3a5bd9"/>', antenna=False))
B.append(bot('pirate', 'Pirate', '#bfe3ff', body='#2a2f4a', eyes='round', mouth='grin',
  face=f'<circle cx="51" cy="63" r="8" fill="#05070f" {S}/><path d="M36 52l30 4" stroke="{INK}" stroke-width="2.5"/><rect x="66" y="73" width="4" height="4" fill="#ffd27a"/>',
  hat=f'<path d="M22 44q42-26 84 0q-10-4-20 2q-22-24-44 0q-10-6-20-2z" fill="#1b1f3a" {S}/><path d="M42 46q22-30 44 0" fill="#1b1f3a" {S}/><circle cx="64" cy="36" r="5" fill="#fff"/><path d="M58 42l12 2M70 42l-12 2" stroke="#fff" stroke-width="2"/>',
  body_deco='<path d="M28 104h72" stroke="#e5484d" stroke-width="6"/>', antenna=False))
B.append(bot('firefighter', 'Firefighter', '#ffe4b8', body='#c9a46a', eyes='angry', mouth='smile',
  hat=f'<path d="M34 44a30 22 0 0 1 60 0z" fill="#e5484d" {S}/><path d="M20 46q44 -6 88 0q-4 6-12 4H32q-8 2-12-4z" fill="#c4363b" {S}/><path d="M58 22h12l2 14H56z" fill="#ffd27a" {S}/>',
  body_deco='<path d="M30 112h68M30 122h68" stroke="#ffd27a" stroke-width="5"/>', antenna=False))
B.append(bot('builder', 'Builder', '#d5e0ff', body='#ff8a2a', eyes='squint', mouth='smile',
  hat=f'<path d="M34 44a30 24 0 0 1 60 0z" fill="#ffd23f" {S}/><path d="M26 44h76v6H26z" fill="#ffd23f" {S}/><path d="M64 20v24" {S}/>',
  face='<path d="M93 52q4 6 0 9q-4-3 0-9z" fill="#7fd7ff"/>',
  body_deco='<path d="M40 98v32M88 98v32" stroke="#e6f0ff" stroke-width="5"/><path d="M30 116h68" stroke="#e6f0ff" stroke-width="4"/>', antenna=False))
B.append(bot('cowboy', 'Cowboy', '#ffe0a8', body='#5a7bd1', eyes='squint', mouth='smirk',
  hat=f'<path d="M14 44q8 10 50 6q42 4 50-6q-8 4-24 2q2-22-10-24q-8 4-16 0q-12 2-10 24q-16 2-24-2z" fill="#9a5b2b" {S}/><path d="M46 44q18 4 36 0" stroke="#5a3214" stroke-width="4"/>',
  body_deco=f'<path d="M44 96h40l-20 18z" fill="#e5484d" {S}/><circle cx="56" cy="102" r="1.5" fill="#fff"/><circle cx="70" cy="102" r="1.5" fill="#fff"/>', antenna=False))
B.append(bot('detective', 'Detective', '#e6dcc8', body='#b08a5a', eyes='squint', mouth='flat',
  hat=f'<path d="M24 46q40-8 80 0q-6 4-14 2H38q-8 2-14-2z" fill="#7a6040" {S}/><path d="M40 44q0-20 24-22q24 2 24 22z" fill="#8a7050" {S}/><path d="M42 40h44" stroke="#3a2a18" stroke-width="5"/>',
  front=f'<circle cx="77" cy="63" r="15" fill="#bdf0ff" fill-opacity=".35" stroke="#5a3214" stroke-width="5"/><circle cx="77" cy="63" r="10" fill="{GLOW}"/><circle cx="80" cy="59" r="4" fill="#fff"/><path d="M88 74l16 18" stroke="#5a3214" stroke-width="7" stroke-linecap="round"/>',
  body_deco='<path d="M50 96l14 20 14-20" fill="#f5efe0"/>', antenna=False))
B.append(bot('wizard', 'Wizard', '#2a1f55', body='#6a4bd8', eyes='wink', mouth='none', back=STARS,
  hat=f'<path d="M30 46l30-42q8 6 6 14l32 28z" fill="#6a4bd8" {S}/><path d="M26 46h76" stroke="{INK}" stroke-width="6"/><path d="M60 24l2 4 4 1-3 3 1 4-4-2-4 2 1-4-3-3 4-1z" fill="#ffd27a"/><circle cx="76" cy="36" r="2.5" fill="#ffd27a"/>',
  front=f'<path d="M42 74q22 6 44 0q2 30-22 50q-24-20-22-50z" fill="#f2f4fa" {S}/><path d="M56 88q8 4 16 0M58 100q6 3 12 0" stroke="#c9d0e0" stroke-width="2" fill="none"/>', antenna=False))
B.append(bot('dj', 'DJ', '#ff9ad5', body='#1b1f3a', eyes='shades', mouth='grin',
  hat=f'<path d="M24 62q0-38 40-38t40 38" fill="none" stroke="#1b1f3a" stroke-width="7"/><rect x="16" y="54" width="16" height="24" rx="7" fill="#5cf2ff" {S}/><rect x="96" y="54" width="16" height="24" rx="7" fill="#5cf2ff" {S}/>',
  body_deco='<path d="M54 108l6 10 4-16 4 16 6-10" fill="none" stroke="#5cf2ff" stroke-width="3"/>', antenna=False))
B.append(bot('scientist', 'Mad scientist', '#d6ffe9', body='#ffffff', eyes='big', mouth='wavy',
  back='<path d="M18 52q-10-14 4-22q0-14 16-12q10-12 26-6q16-6 26 6q16-2 16 12q14 8 4 22z" fill="#eef1f8" stroke="#c9d0e0" stroke-width="2"/>',
  hat=f'<path d="M34 46h60" stroke="#5a6680" stroke-width="4"/><circle cx="52" cy="44" r="8" fill="#ffd27a" {S}/><circle cx="76" cy="44" r="8" fill="#ffd27a" {S}/>',
  front=f'<path d="M86 100v-8h10v8l8 18H78z" fill="#6effc8" fill-opacity=".85" {S}/><circle cx="90" cy="86" r="3" fill="#6effc8"/><circle cx="96" cy="80" r="2" fill="#6effc8"/>',
  body_deco=f'<path d="M50 96l14 14 14-14" fill="none" {S}/>', antenna=False))
B.append(bot('coder', 'Programmer', '#cdd6ff', body='#3a3f5c', eyes='tired', mouth='flat',
  back=f'<path d="M22 100q-6-64 42-68q48 4 42 68z" fill="#3a3f5c" {S}/>',
  body_deco='<text x="64" y="120" font-family="monospace" font-size="14" font-weight="700" fill="#5cf2ff" text-anchor="middle">&lt;/&gt;</text>',
  front=f'<rect x="86" y="96" width="20" height="22" rx="3" fill="#fff" {S}/><path d="M106 102q8 0 8 6t-8 6" fill="none" {S}/><path d="M92 92q2-4 0-8M100 92q2-4 0-8" stroke="#8f9bb8" stroke-width="2" fill="none"/>', antenna=False))
B.append(bot('farmer', 'Farmer', '#c8f0a8', body='#3a6fd1', eyes='happy', mouth='smile',
  hat=f'<path d="M16 46q48-10 96 0q-10 6-20 4H36q-10 2-20-4z" fill="#f2cf6b" {S}/><path d="M40 46q0-22 24-22t24 22z" fill="#f2cf6b" {S}/><path d="M40 40h48" stroke="#e5484d" stroke-width="4"/>',
  face='<path d="M70 77l22 8" stroke="#d9b24a" stroke-width="2.5"/><path d="M92 85l4-4M92 85l5 1M90 84l3-5" stroke="#d9b24a" stroke-width="2"/>',
  body_deco=f'<rect x="44" y="104" width="40" height="26" fill="#2f5bb0" {S}/><circle cx="48" cy="108" r="2.5" fill="#ffd27a"/><circle cx="80" cy="108" r="2.5" fill="#ffd27a"/>', antenna=False))
B.append(bot('pilot', 'Pilot', '#bfe8ff', body='#6b4a2b', eyes='round', mouth='smirk',
  hat=f'<path d="M30 52q0-30 34-30t34 30" fill="#7a5532" {S}/><rect x="40" y="38" width="20" height="12" rx="6" fill="#9fe8ff" {S}/><rect x="68" y="38" width="20" height="12" rx="6" fill="#9fe8ff" {S}/><path d="M60 44h8" {S}/>',
  body_deco=f'<path d="M40 98q24 12 48 0l-6 10q-18 6-36 0z" fill="#fff" {S}/><path d="M82 106l12 20" stroke="#fff" stroke-width="7" stroke-linecap="round"/>', antenna=False))
B.append(bot('ninja', 'Ninja', '#ffd0d0', body='#1b1f3a', head='#2a2f4a', eyes='angry', mouth='none',
  face='<rect x="38" y="68" width="52" height="15" rx="4" fill="#2a2f4a"/>',
  hat=f'<path d="M30 48h68" stroke="#e5484d" stroke-width="7"/><path d="M98 48l16-8M98 50l14 6" stroke="#e5484d" stroke-width="5" stroke-linecap="round"/>', antenna=False))
B.append(bot('royal', 'Royalty', '#ffe9a8', body='#b3243a', eyes='squint', mouth='smirk',
  back=f'<path d="M20 130q4-40 24-36h40q20-4 24 36z" fill="#d83a52" {S}/>',
  hat=f'<path d="M38 44V20l13 12 13-16 13 16 13-12v24z" fill="#ffd23f" {S}/><circle cx="64" cy="34" r="3.5" fill="#e5484d"/><circle cx="48" cy="38" r="2.5" fill="#5cf2ff"/><circle cx="80" cy="38" r="2.5" fill="#5cf2ff"/>',
  body_deco='<path d="M44 98h40" stroke="#fff" stroke-width="6" stroke-dasharray="4 4"/>', antenna=False))
B.append(bot('lovebot', 'Hopeless romantic', '#ffd6ec', body='#ff7ad1', eyes='hearts', mouth='smile',
  body_deco='<path d="M64 124l-9-9a6 6 0 0 1 9-8a6 6 0 0 1 9 8z" fill="#fff"/>',
  front='<path d="M100 28l-5-5a3 3 0 0 1 5-3a3 3 0 0 1 5 3zM20 34l-4-4a2.5 2.5 0 0 1 4-3a2.5 2.5 0 0 1 4 3z" fill="#ff4fa3"/>'))
B.append(bot('glitch', 'Monday morning', '#e2e2ea', body='#8f9bb8', eyes='dizzy', mouth='wavy',
  front='<path d="M84 22q6 4 2 10M92 18q8 6 3 16" fill="none" stroke="#8f9bb8" stroke-width="2.5" stroke-linecap="round"/><path d="M40 52l6 4M82 76l6-3" stroke="#ff7ad1" stroke-width="2" opacity=".8"/>'))
# ---- countries
B.append(bot('france', 'France', '#dfe8ff', body='#ffffff', eyes='squint', mouth='smirk', face='<path d="M54 74q5-3 10 0q5-3 10 0" fill="none" stroke="#1b1f3a" stroke-width="2.5"/>',
  hat=f'<ellipse cx="60" cy="42" rx="28" ry="9" fill="#1b1f3a" transform="rotate(-8 60 42)"/><path d="M60 32v-5" {S}/>',
  body_deco='<path d="M30 106h68M28 116h72M28 126h72" stroke="#2c3e8f" stroke-width="5"/>',
  front=f'<path d="M84 128l26-40q5-4 6 2l-24 42z" fill="#e0a85a" {S}/><path d="M100 98l4 3M96 104l4 3M92 110l4 3" stroke="#a8742c" stroke-width="2"/>', antenna=False))
B.append(bot('greece', 'Greece', '#cfe6ff', body='#ffffff', eyes='happy', mouth='grin',
  hat=''.join(f'<ellipse cx="{x}" cy="{y}" rx="6" ry="3" fill="#7fb04a" stroke="#4a7a2a" stroke-width="1.2" transform="rotate({r} {x} {y})"/>' for x, y, r in [(36,48,-60),(40,40,-40),(48,34,-20),(58,31,-8),(70,31,8),(80,34,20),(88,40,40),(92,48,60)]),
  body_deco=f'<path d="M28 108q30-14 72 22H28z" fill="#f2f4fa" {S}/><path d="M34 104l52 26" stroke="#3a5bd9" stroke-width="4"/>', antenna=False))
B.append(bot('uk', 'United Kingdom', '#ffe0e0', body='#d42a33', eyes='squint', mouth='flat',
  hat=f'<path d="M34 50q-4-44 30-44t30 44z" fill="#14161f" {S}/><path d="M34 50q-2 20 6 30M94 50q2 20-6 30" stroke="#ffd27a" stroke-width="2.5" fill="none"/>',
  body_deco='<circle cx="64" cy="106" r="2.5" fill="#ffd27a"/><circle cx="64" cy="116" r="2.5" fill="#ffd27a"/><circle cx="64" cy="126" r="2.5" fill="#ffd27a"/><path d="M28 100h72" stroke="#fff" stroke-width="3"/>', antenna=False))
B.append(bot('canada', 'Canada', '#ffe3e3', body='#d42a33', eyes='happy', mouth='smile',
  hat=f'<path d="M16 46q48-8 96 0q-8 5-18 3H34q-10 2-18-3z" fill="#9a6b3a" {S}/><path d="M42 46q-2-22 10-24l12 6 12-6q12 2 10 24z" fill="#b0804a" {S}/><path d="M44 42h40" stroke="#5a3214" stroke-width="4"/>',
  body_deco='<path d="M64 102l3 6 5-2-1 6 5 1-6 5 1 4-7-1v6h-1v-6l-7 1 1-4-6-5 5-1-1-6 5 2z" fill="#fff"/>', antenna=False))
B.append(bot('italy', 'Italy', '#d6f5d6', body='#ffffff', eyes='happy', mouth='grin',
  hat=f'<path d="M24 44q40-6 80 0q-6 4-14 3H38q-8 1-14-3z" fill="#f2cf6b" {S}/><path d="M42 44v-16q22-6 44 0v16z" fill="#f2cf6b" {S}/><path d="M42 36q22-5 44 0" stroke="#d42a33" stroke-width="5" fill="none"/>',
  body_deco='<path d="M30 106h68M28 116h72M28 126h72" stroke="#d42a33" stroke-width="5"/>',
  front=f'<path d="M84 96l24 6-14 26z" fill="#f2c25a" {S}/><path d="M84 96l24 6" stroke="#d98a2a" stroke-width="5"/><circle cx="95" cy="108" r="3" fill="#d42a33"/><circle cx="98" cy="117" r="2.5" fill="#d42a33"/>', antenna=False))
B.append(bot('scotland', 'Scotland', '#d8e6ff', body='#2c5aa0', eyes='round', mouth='none',
  hat=f'<ellipse cx="64" cy="40" rx="34" ry="10" fill="#2c3e8f" {S}/><path d="M34 40h60M44 32v14M58 30v16M72 30v16M86 32v14" stroke="#d42a33" stroke-width="2.5"/><circle cx="64" cy="27" r="6" fill="#d42a33" {S}/>',
  front=f'<path d="M36 72q28 6 56 0q4 26-28 44q-32-18-28-44z" fill="#e8742a" {S}/><path d="M50 84q4 10 0 18M64 86v22M78 84q-4 10 0 18" stroke="#b8501a" stroke-width="2" fill="none"/>', antenna=False))
B.append(bot('japan', 'Japan', '#fff0f0', body='#ffffff', eyes='angry', mouth='grin',
  hat=f'<path d="M30 46h68" stroke="#fff" stroke-width="9"/><path d="M30 46h68" stroke="{INK}" stroke-width="1.5" stroke-dasharray="0" opacity=".3"/><circle cx="64" cy="46" r="5" fill="#d42a33"/>',
  body_deco=f'<path d="M50 96l14 16 14-16" fill="none" {S}/><path d="M28 118h72" stroke="#2c3e8f" stroke-width="6"/>',
  front=f'<rect x="88" y="104" width="22" height="12" rx="6" fill="#fff" {S}/><rect x="90" y="102" width="18" height="6" rx="3" fill="#ff8a5a"/>'))
B.append(bot('mexico', 'Mexico (luchador)', '#c8f5e4', body='#1fa36b', eyes='round', mouth='grin', head='#d42a33',
  face=f'<path d="M38 52q13-6 26 4q13-10 26-4" fill="none" stroke="#ffd23f" stroke-width="3"/><path d="M44 56l7 3 7-3M70 56l7 3 7-3" stroke="#fff" stroke-width="2" fill="none"/>',
  hat=f'<path d="M64 40l-6-12h12z" fill="#ffd23f" {S}/><path d="M40 42l6-8M88 42l-6-8" stroke="#ffd23f" stroke-width="3"/>',
  body_deco='<path d="M40 112h48" stroke="#ffd23f" stroke-width="8"/><circle cx="64" cy="112" r="7" fill="#ffd23f"/>', antenna=False))
B.append(bot('brazil', 'Brazil', '#c8f0c0', body='#ffd23f', eyes='happy', mouth='grin',
  body_deco='<path d="M28 104h72" stroke="#1fa36b" stroke-width="6"/><text x="64" y="125" font-family="sans-serif" font-size="16" font-weight="800" fill="#1fa36b" text-anchor="middle">10</text>',
  front=f'<circle cx="102" cy="108" r="13" fill="#fff" {S}/><path d="M102 101l6 4-2 7h-8l-2-7z" fill="{INK}"/>'))
B.append(bot('usa', 'USA', '#dfe6ff', body='#2c3e8f', eyes='wink', mouth='grin',
  hat=f'<path d="M24 44q40-6 80 0q-6 5-14 4H38q-8 1-14-4z" fill="#2c3e8f" {S}/><path d="M42 44V8h44v36z" fill="#fff" {S}/><path d="M42 16h44M42 26h44" stroke="#d42a33" stroke-width="5"/><rect x="42" y="34" width="44" height="8" fill="#2c3e8f"/><circle cx="56" cy="38" r="1.5" fill="#fff"/><circle cx="64" cy="38" r="1.5" fill="#fff"/><circle cx="72" cy="38" r="1.5" fill="#fff"/>',
  body_deco='<path d="M64 102l2.5 5 5.5.8-4 3.9 1 5.5-5-2.7-5 2.7 1-5.5-4-3.9 5.5-.8z" fill="#fff"/>', antenna=False))
B.append(bot('viking', 'Viking', '#d9ecff', body='#7a5532', eyes='angry', mouth='none',
  hat=f'<path d="M34 46a30 26 0 0 1 60 0z" fill="#aab4cc" {S}/><path d="M34 40q-16-4-14-28q8 14 18 18zM94 40q16-4 14-28q-8 14-18 18z" fill="#f2f0e6" {S}/><path d="M64 20v26" {S}/>',
  front=f'<path d="M36 72q28 6 56 0q2 22-14 34l-2 18-6-12-6 12-6-12-6 12-2-18q-16-12-14-34z" fill="#e8742a" {S}/><circle cx="56" cy="110" r="2.5" fill="#aab4cc"/><circle cx="72" cy="110" r="2.5" fill="#aab4cc"/>', antenna=False))
B.append(bot('australia', 'Australia', '#ffe6bf', body='#7a8f4a', eyes='happy', mouth='grin',
  hat=f'<path d="M16 46q48-8 96 0q-8 5-18 3H34q-10 2-18-3z" fill="#b08a5a" {S}/><path d="M40 46q0-22 24-22t24 22z" fill="#c09a6a" {S}/>' + ''.join(f'<path d="M{x} 49v{l}" stroke="{INK}" stroke-width="1.5"/><rect x="{x-2.5}" y="{49+l}" width="5" height="7" rx="1.5" fill="#d9a76a" stroke="{INK}" stroke-width="1.2"/>' for x, l in [(24,8),(36,14),(50,6),(78,6),(92,14),(104,8)]),
  antenna=False))
B.append(bot('egypt', 'Egypt', '#ffeec2', body='#ffffff', eyes='squint', mouth='smirk',
  back=f'<path d="M30 46q-8 30-12 56h22l-6-56zM98 46q8 30 12 56H88l6-56z" fill="#ffd23f" {S}/><path d="M22 70h14M20 84h16M92 70h14M92 84h16" stroke="#2c5aa0" stroke-width="4"/>',
  hat=f'<path d="M28 50q2-30 36-30t36 30z" fill="#ffd23f" {S}/><path d="M36 32h56M32 42h64" stroke="#2c5aa0" stroke-width="4"/><path d="M64 22q6-6 4-12q-6 2-6 8" fill="#ffd23f" {S}/>',
  body_deco=f'<path d="M36 98q28 14 56 0v8q-28 14-56 0z" fill="#2c5aa0" {S}/>', antenna=False))
B.append(bot('germany', 'Germany', '#fff2c8', body='#ffffff', eyes='happy', mouth='grin',
  hat=f'<path d="M26 46q38-6 76 0q-6 4-14 3H40q-8 1-14-3z" fill="#2f6b3a" {S}/><path d="M42 46q0-22 22-22t22 22z" fill="#2f6b3a" {S}/><path d="M80 34q14-14 16-28q-10 10-20 26z" fill="#c9d0e0" {S}/><path d="M42 40h44" stroke="#c4363b" stroke-width="3"/>',
  body_deco=f'<path d="M44 96v34M84 96v34" stroke="#6b4a2b" stroke-width="7"/><path d="M44 110h40" stroke="#6b4a2b" stroke-width="5"/>',
  front=f'<path d="M86 96h18v28H86z" fill="#ffd23f" fill-opacity=".9" {S}/><path d="M84 94q10-8 22 0" fill="#fff" {S}/><path d="M104 102q8 0 8 8t-8 8" fill="none" {S}/>', antenna=False))
B.append(bot('classic', 'Classic Talos bot', '#cfd8ff', body='#9b7bff', eyes='round', mouth='smile'))
json.dump(B, open(os.path.join(OUT, 'index.json'), 'w'))
print(len(B), 'bots')
