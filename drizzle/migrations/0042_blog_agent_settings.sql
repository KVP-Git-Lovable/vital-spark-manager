-- Blog Agent settings copied from the staging clinic (business profile, topic types, links, rules).
-- No blogs. The industry is set to "clinic", which adds the medical disclaimer and safety checks.
INSERT INTO public.blog_agent_settings (key, value)
VALUES ('agent', $blog${
 "approver": "writer",
 "autoPictures": true,
 "avoidWords": "",
 "dailyRuns": 5,
 "language": "English",
 "links": {
  "max": 5,
  "on": true
 },
 "phrases": "",
 "picQuality": "standard",
 "pictureMode": "attach",
 "pictures": "both",
 "profile": {
  "address": "Vyasa Rao Road, Kadri Kambla Road Mangaluru, Karnataka 575003",
  "audience": "Families and individuals in coastal Karnataka who care about evidence-based skin health. They seek honest, medical-grade solutions for concerns like acne, sun damage, and hair thinning in a humid climate.",
  "facts": "The clinic is led by Dr. Vindhya A. Pai and was founded in 2018.,They use US-FDA cleared diode lasers tailored to Indian skin tones.,Treatments include Revlite Q-Switched Nd:YAG, Emsculpt Neo, and HydraFacial.,Medical dermatology services cover eczema, psoriasis, vitiligo, and pregnancy-related skin issues.,Never promise results or quote prices.",
  "format": {
   "faq": 0,
   "intro": 4,
   "list": true,
   "notes": "Blogs open with a short summary of the treatment or habit. Headings are descriptive statements, and the posts end with a 'More to watch & read' section featuring video content.",
   "sections": 2,
   "table": false,
   "words": 360
  },
  "knownBlogs": [
   {
    "excerpt": "",
    "title": "Laser 0:59 Laser hair reduction: how it works and what to expect Watch & read"
   },
   {
    "excerpt": "",
    "title": "Hair 0:47 Hair getting thinner? Understanding PRP and GFC Watch & read"
   },
   {
    "excerpt": "",
    "title": "Skin texture 0:38 Crepey skin and acne scars: RF microneedling and picosecond laser Watch & read"
   },
   {
    "excerpt": "",
    "title": "Body 1:04 Emsculpt Neo: body contouring in about 30 minutes Watch & read"
   },
   {
    "excerpt": "",
    "title": "Skin & lifestyle How your diet can affect your skin 4 min read"
   },
   {
    "excerpt": "",
    "title": "Acne Acne treatment: what a dermatologist can do beyond creams from the chemist 5 min read"
   }
  ],
  "layout": {
   "align": "left",
   "byline": true,
   "caps": true,
   "corners": "soft",
   "cta": {
    "button": "Book a consultation",
    "title": "Simply. Better. Skin."
   },
   "footer": "dark",
   "hero": "banner",
   "label": "The journal",
   "menu": [
    "Treatments",
    "Skin AI",
    "About",
    "Blog",
    "Contact"
   ],
   "nav": "centre",
   "navTone": "page",
   "numbers": false,
   "progress": false,
   "related": true,
   "topStrip": "Open Mon to Sat 10am–8pm +91 96201 23030",
   "width": "medium"
  },
  "links": [
   {
    "label": "Laser Hair Reduction",
    "term": "Laser Hair Reduction",
    "to": "/treatments/laser-hair-reduction"
   },
   {
    "label": "Chemical Peels",
    "term": "Chemical Peels",
    "to": "/treatments/chemical-peels"
   },
   {
    "label": "GFC (Growth Factor Concentrate)",
    "term": "GFC for hair",
    "to": "/treatments/gfc-hair"
   },
   {
    "label": "Scar Treatment",
    "term": "Acne Scar Treatment",
    "to": "/treatments/scar-treatment"
   },
   {
    "label": "Revlite Laser",
    "term": "Revlite Laser",
    "to": "/treatments/revlite-laser"
   },
   {
    "label": "Emface",
    "term": "Emface",
    "to": "/treatments/emface"
   },
   {
    "label": "PRP for Hair",
    "term": "PRP for Hair",
    "to": "/treatments/prp-hair"
   },
   {
    "label": "Tattoo Removal",
    "term": "Tattoo Removal",
    "to": "/treatments/tattoo-removal"
   },
   {
    "label": "Aesthetic Medicine",
    "term": "Dermal Fillers",
    "to": "/treatments/dermal-fillers"
   },
   {
    "label": "Pore Refining",
    "term": "Pore Refining",
    "to": "/treatments/pore-refining"
   },
   {
    "label": "Scalp Booster",
    "term": "Scalp Booster",
    "to": "/treatments/scalp-booster"
   },
   {
    "label": "QR678 Neo",
    "term": "QR678 Neo",
    "to": "/treatments/qr678-neo"
   }
  ],
  "name": "The Skin Clinic",
  "neverSay": "fully cure",
  "summary": "The Skin Clinic is a family dermatology practice in Mangaluru providing medical, laser, and aesthetic skin care. They offer specialized treatments for acne, hair loss, pigmentation, and anti-ageing led by qualified dermatologists.",
  "theme": {
   "accent": "#61856d",
   "background": "#fafaf8",
   "bodyFont": "Karla",
   "googleFonts": "Cormorant Garamond,Karla",
   "headingFont": "Cormorant Garamond",
   "ink": "#101c28",
   "line": "#e7e8ea",
   "logo": "https://theskinclinic.org.in/__l5e/assets-v1/cb7ec4e8-df1a-4c56-b1ee-9d3314341f44/logo.png",
   "muted": "#505963",
   "soft": "#d9e9dd"
  },
  "timings": "Mon to Sat 10:00 am – 8:00 pm",
  "tone": "Considered, medical, honest and simple",
  "url": "https://theskinclinic.org.in/",
  "kind": "clinic"
 },
 "runCapInr": 5,
 "style": "Warm and clear",
 "targetScore": 80,
 "types": [
  {
   "custom": true,
   "id": "s-coastal-skin-science",
   "name": "Coastal Skin Science",
   "on": true
  },
  {
   "custom": true,
   "id": "s-treatment-explainers",
   "name": "Treatment Explainers",
   "on": true
  },
  {
   "custom": true,
   "id": "s-hair-restoration-insights",
   "name": "Hair Restoration Insights",
   "on": true
  },
  {
   "custom": true,
   "id": "s-aesthetic-medicine-guides",
   "name": "Aesthetic Medicine Guides",
   "on": true
  },
  {
   "custom": true,
   "id": "s-dermatologist-routines",
   "name": "Dermatologist Routines",
   "on": true
  },
  {
   "custom": true,
   "id": "s-scar-and-texture-care",
   "name": "Scar and Texture Care",
   "on": true
  }
 ],
 "useWords": ""
}$blog$::jsonb)
ON CONFLICT (key) DO UPDATE SET value = excluded.value;
