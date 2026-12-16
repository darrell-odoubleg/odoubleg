// First content of the site, used once to fill an empty database. Text comes from the
// WordPress site (odoubleg.com, December 2026); after setup, pages are edited at /admin and
// live in db/site.db, so changing this file does nothing to a running site.
const services = require('./services.json');

const CAT = {
  'Audio Services': { anchor: 'audio', icon: 'audio', image: '/img/line-array.jpg', alt: 'Line array speakers flown on a stage', text: 'Front of house and monitor mixing, microphone packages and sound systems sized for the room, the theater or the festival field.' },
  'Lighting Services': { anchor: 'lighting', icon: 'lighting', image: '/img/stage-lighting.jpg', alt: 'Stage lights over an outdoor concert stage', text: 'Intelligent and conventional fixtures, consoles, atmospherics, rigging and truss, designed and run by people who light shows for a living.' },
  'Video Services': { anchor: 'video', icon: 'video', image: '/img/video-camera.jpg', alt: 'Camera filming a concert with the stage on screen', text: 'IMAG camera work, LED video walls and projection, so every seat in the house sees the show.' },
  'Stage & Production Management': { anchor: 'stage', icon: 'stage', image: '/img/crew-foh.jpg', alt: 'O Double G crew planning at front of house', text: 'Stage services, production coordination and experienced crews, from the first site survey to the last truck out.' },
  'Power & Infrastructure': { anchor: 'power', icon: 'power', image: '/img/power-generator.jpg', alt: 'Generator beside tents and a stage at a festival', text: 'Power distribution and the infrastructure behind the stage that keeps every show running.' },
};

const serviceBlocks = services.map((c) => ({
  type: 'service', anchor: CAT[c.name].anchor, icon: CAT[c.name].icon, kicker: '', heading: c.name, text: CAT[c.name].text,
  image: CAT[c.name].image, image_alt: CAT[c.name].alt,
  groups: c.groups.map((g) => ({ title: g.name, items: g.items })),
}));

const cta = { type: 'cta', kicker: 'Let’s talk', heading: 'Ready to discuss your event?', text: 'Tell us about your show, your venue and your dates. We’ll put together the right crew and production for it.', button_label: '', button_link: '' };

const pages = [
  {
    slug: '', name: 'Home',
    title: 'O Double G Live Productions | Concert & Theater Production, Great Falls MT',
    description: 'Professional concert, theater and live event production from Great Falls, Montana: audio, lighting, video, staging, power and experienced crews.',
    blocks: [
      { type: 'hero', heading: 'O Double G', subheading: 'Live Productions', tagline: 'Concert · Theater · Live Event Production', text: 'Professional concert & theater production services from Great Falls, Montana.', button1_label: 'Our services', button1_link: '/services/', button2_label: 'Get in touch', button2_link: '/contact/' },
      { type: 'cards', kicker: 'What we do', heading: 'Production services', intro: 'Everything a show needs on the technical side, planned and run by one team.', items: [
        { icon: 'audio', title: 'Audio', text: 'FOH and monitor mixing, microphone packages and line array sound systems.', link: '/services/#audio' },
        { icon: 'lighting', title: 'Lighting', text: 'Intelligent and conventional lighting, control, atmospherics, rigging and truss.', link: '/services/#lighting' },
        { icon: 'video', title: 'Video', text: 'IMAG camera work, LED video walls and high-lumen projection.', link: '/services/#video' },
        { icon: 'stage', title: 'Stage & Production Management', text: 'Stage services, production coordination and skilled crews.', link: '/services/#stage' },
        { icon: 'power', title: 'Power & Infrastructure', text: 'Power distribution, generators and the structures behind the stage.', link: '/services/#power' },
      ] },
      { type: 'stats', items: [{ number: '15', suffix: '+', label: 'Years of experience' }, { number: '300', suffix: '+', label: 'Events produced' }, { number: '30', suffix: '+', label: 'Happy clients' }] },
      { type: 'split', kicker: 'Why choose us', heading: 'Why choose O Double G Live Productions?', image: '/img/crew-foh.jpg', image_alt: 'O Double G crew at the front of house position', html: '<p>O Double G Live Productions combines decades of live event expertise with a commitment to reliable, professional service. Based in Great Falls, Montana, we’ve supported concerts, theater productions, and festivals throughout the region, from intimate venues to major multi-day events.</p><p>Our experienced team, quality equipment, and solution-focused approach have made us the trusted technical partner for venues and event organizers who demand excellence. When you work with O Double G, you’re partnering with professionals who show up prepared, deliver flawless execution, and stand behind every performance.</p>', button_label: 'About us', button_link: '/about/' },
      { type: 'points', kicker: '', heading: 'What you can count on', items: [
        { icon: 'team', title: 'Experienced Team', text: 'Engineers, technicians and stagehands who have worked concerts, theater and festivals for years.' },
        { icon: 'equipment', title: 'Quality Equipment', text: 'Professional audio, lighting and video from trusted partners, set up and run by our crew.' },
        { icon: 'flexible', title: 'Flexible Solutions', text: 'Scoped to your event, from a single stage to a multi-day festival.' },
        { icon: 'reliable', title: 'Reliable Service', text: 'We show up prepared, keep to the schedule and stand behind every performance.' },
        { icon: 'local', title: 'Local Expertise', text: 'Based in Great Falls and working venues, fairs and festivals across Montana.' },
      ] },
      { type: 'links', kicker: 'Already working with us?', heading: 'Clients & crew', items: [
        { icon: 'team', title: 'Request crew', text: 'Send us a labor request for your event.', link: 'https://requests.odoubleg.com' },
        { icon: 'calendar', title: 'Client portal', text: 'Your booked events, requests and documents.', link: 'https://client.odoubleg.com' },
        { icon: 'smartphone', title: 'Crew app', text: 'Get Lasso and register as O Double G crew.', link: '/crew/' },
      ] },
      cta,
    ],
  },
  {
    slug: 'services', name: 'Services',
    title: 'Services | Audio, Lighting, Video & Stage Production | O Double G',
    description: 'Audio, lighting, video, stage and production management, power and infrastructure for concerts, theater, fairs and festivals across Montana.',
    blocks: [
      { type: 'page_head', kicker: 'What we do', heading: 'Our Services', subheading: 'Full production for concerts, theater, fairs, festivals and corporate events.' },
      ...serviceBlocks,
      cta,
    ],
  },
  {
    slug: 'about', name: 'About',
    title: 'About O Double G LLC | Event Production, Great Falls, Montana',
    description: 'O Double G LLC is an event production and technical services company in Great Falls, Montana, led by Darrell Ogg.',
    blocks: [
      { type: 'page_head', kicker: 'About us', heading: 'O Double G Live Productions', subheading: 'Bringing your vision to life through professional event production.' },
      { type: 'stats', items: [{ number: '15', suffix: '+', label: 'Years of experience' }, { number: '300', suffix: '+', label: 'Events produced' }, { number: '30', suffix: '+', label: 'Happy clients' }] },
      { type: 'split', kicker: 'Who we are', heading: 'Production partners for live entertainment', image: '/img/stage-lighting.jpg', image_alt: 'Concert stage lit in red and yellow', html: '<p>O Double G LLC is a premier event production and technical services company based in Great Falls, Montana, specializing in concert production, theater services, event coordination, and comprehensive technical solutions for live entertainment.</p>' },
      { type: 'bars', kicker: '', heading: 'Our Expertise', items: [{ label: 'Live Concert Production', percent: 95 }, { label: 'Theater Technical Direction', percent: 90 }, { label: 'Festival Production', percent: 95 }, { label: 'Corporate Events', percent: 80 }] },
      { type: 'list', kicker: 'Our services', heading: 'Complete event production', intro: 'We provide complete event production solutions, including:', columns: true, items: [
        'Concert Production – Full-scale concert technical services and production management',
        'Theater Services – Professional theatrical lighting, sound, and technical support',
        'Event Coordination – End-to-end event planning and execution',
        'Audio Production – Complete microphone packages with stands, sound systems, and professional audio equipment',
        'Lighting Design & Implementation – Stage lighting, architectural lighting, spotlight rentals, and custom lighting solutions',
        'Video & IMAG Services – Video walls (including optional 16′ x 9′ upstage configurations with 5mm pitch), projection systems, live image magnification, and picture-in-picture overlay capabilities',
        'Stage & Infrastructure – Professional staging, rigging, and event infrastructure',
        'Labor Services – Skilled technical crew and event staffing',
      ] },
      { type: 'list', kicker: 'Our approach', heading: 'Lasting partnerships', intro: 'At O Double G LLC, we believe in building lasting partnerships through:', columns: false, items: [
        'Solution-Based Scoping – Customized approaches tailored to your specific event requirements',
        'Multi-Year Pricing Options – Flexible contract structures for long-term partnerships',
        'Collaborative Planning – Working seamlessly with your team and local labor resources',
        'Comprehensive Documentation – Detailed equipment lists organized in clear appendices, safety protocols, and transparent specifications',
        'Flexibility – Adaptable solutions that meet evolving event needs',
      ] },
      { type: 'split', flip: true, kicker: 'Leadership', heading: 'Darrell Ogg', image: '/img/crew-foh.jpg', image_alt: 'Production crew at work', html: '<p>Darrell Ogg leads O Double G LLC with a commitment to excellence, innovation, and professional service delivery in the live entertainment and event production industry.</p><p><strong>Join our team:</strong> we’re always seeking passionate, skilled professionals eager to contribute to the world of live entertainment.</p>', button_label: 'Careers', button_link: '/careers/' },
      cta,
    ],
  },
  {
    slug: 'careers', name: 'Careers',
    title: 'Careers | Join the O Double G Crew | Great Falls, Montana',
    description: 'Work concerts, theater, fairs and festivals across Montana. Apply to join the O Double G LLC production crew.',
    blocks: [
      { type: 'page_head', kicker: 'Careers', heading: 'Join Our Team', subheading: 'Concerts, theater, fairs and festivals across Montana and beyond.' },
      { type: 'text', align: 'center', big: true, html: '<p>At O Double G LLC, we’re always on the lookout for passionate, skilled professionals who are eager to contribute to the world of live entertainment and event production. Based in Great Falls, Montana, we create unforgettable experiences through innovative technical solutions and expert execution.</p>' },
      { type: 'points', kicker: 'Life on the crew', heading: 'Why work with us', items: [
        { icon: 'spark', title: 'Dynamic Work Environment', text: 'Every event is unique. You’ll work on diverse projects from concerts and theater productions to large-scale fairs and festivals across Montana and beyond.' },
        { icon: 'growth', title: 'Growth Opportunities', text: 'We invest in our team’s professional development. Learn from industry veterans and expand your technical expertise across audio, lighting, video, and staging.' },
        { icon: 'team', title: 'Collaborative Culture', text: 'Join a tight-knit team that values creativity, problem-solving, and mutual respect. We work together to bring our clients’ visions to life.' },
        { icon: 'heart', title: 'Meaningful Impact', text: 'Your work directly contributes to creating memorable experiences for thousands of attendees at events throughout the region.' },
      ] },
      { type: 'list', kicker: '', heading: 'What We Offer', columns: true, items: [
        'Competitive Compensation – Pay commensurate with experience',
        'Hands-On Training – Learn from experienced professionals',
        'Diverse Projects – Work on concerts, theater, fairs, and corporate events',
        'Professional Development – Opportunities to expand your skill set',
        'Team Environment – Collaborative and supportive workplace culture',
        'Industry Connections – Network with professionals across the live entertainment industry',
      ] },
      { type: 'points', kicker: '', heading: 'Our Values', items: [
        { icon: 'star', title: 'Excellence', text: 'We deliver exceptional quality in every project.' },
        { icon: 'spark', title: 'Innovation', text: 'We embrace new technologies and creative solutions.' },
        { icon: 'safety', title: 'Safety', text: 'We prioritize the well-being of our team and attendees.' },
        { icon: 'reliable', title: 'Integrity', text: 'We build trust through honest, reliable service.' },
        { icon: 'team', title: 'Collaboration', text: 'We succeed together as a team.' },
      ] },
      { type: 'apply', kicker: 'How to apply', heading: 'Ready to join the crew?', text: '<p>Send us a few details and we’ll be in touch by text or email. Hired crew finish onboarding in our crew app.</p>', positions: [] },
    ],
  },
  {
    slug: 'crew', name: 'Crew',
    title: 'Crew App (Lasso) | O Double G Crew',
    description: 'O Double G crew use the Lasso mobile app for shows, schedules and check-in. Get the app, register and read the guide.',
    blocks: [
      { type: 'page_head', kicker: 'For our crew', heading: 'Crew App', subheading: 'Shows, schedules and check-in in the Lasso mobile app.' },
      { type: 'crew_app', kicker: '', heading: 'Getting started with Lasso', image: '/img/lasso-app.jpg', image_alt: 'Lasso mobile app', text: '<p>O Double G schedules crew through Lasso. Register once with O Double G, then accept shows and see your call times right on your phone.</p>' },
      { type: 'links', kicker: '', heading: 'Not on the crew yet?', items: [{ icon: 'team', title: 'Apply to join', text: 'Tell us about your experience.', link: '/careers/#apply' }] },
    ],
  },
  {
    slug: 'contact', name: 'Contact',
    title: 'Contact O Double G Live Productions | 406.590.4753',
    description: 'Talk to O Double G Live Productions about concert, theater and event production in Montana. Call 406.590.4753 or send us a message.',
    blocks: [
      { type: 'page_head', kicker: 'Contact', heading: 'Get In Touch', subheading: 'Tell us about your event. We usually reply within one business day.' },
      { type: 'contact', kicker: 'Contact information', heading: 'Let’s talk about your show', text: '<p>Call, email, or send the form and we’ll get back to you.</p>', topics: [] },
      { type: 'links', kicker: '', heading: 'For clients', items: [
        { icon: 'team', title: 'Request crew', text: 'Stagehands and technicians for your dates.', link: 'https://requests.odoubleg.com' },
        { icon: 'calendar', title: 'Client portal', text: 'Booked events, requests and documents.', link: 'https://client.odoubleg.com' },
      ] },
    ],
  },
  {
    slug: 'privacy', name: 'Privacy',
    title: 'Privacy | O Double G LLC',
    description: 'How O Double G LLC handles what you send through this website.',
    blocks: [
      { type: 'page_head', kicker: '', heading: 'Privacy', subheading: '' },
      { type: 'text', align: 'left', html: '<h2>What we collect</h2><p>When you send the contact form or a crew application, we receive what you type in it: your name, email address, phone number and message, and for applications the work you’re interested in, your experience and availability. We use it only to answer you or to consider your application.</p><h2>Where it goes</h2><p>Messages are emailed to our team through our Microsoft 365 account and kept in our website’s admin area. We don’t sell or share them, and we don’t add you to a mailing list.</p><h2>Cookies</h2><p>This website uses no advertising or tracking cookies. A cookie is set only when O Double G staff sign in to edit the website.</p><h2>Questions</h2><p>Email <a href="mailto:info@odoubleg.com">info@odoubleg.com</a> or call 406.590.4753, and we’ll tell you what we hold or delete it.</p>' },
    ],
  },
];

const settings = {
  business_name: 'O Double G Live Productions',
  legal_name: 'O Double G LLC',
  tagline: 'Concert · Theater · Live Event Production',
  footer_text: 'Professional concert, theater and live event production from Great Falls, Montana.',
  city: 'Great Falls', state: 'MT', state_name: 'Montana',
  phone_display: '406.590.4753', phone_tel: '4065904753',
  email: 'info@odoubleg.com',
  facebook_url: 'https://www.facebook.com/odoublgllc',
  instagram_url: 'https://www.instagram.com/odoublegllc',
  request_crew_url: 'https://requests.odoubleg.com',
  client_login_url: 'https://client.odoubleg.com',
  lasso_register_url: 'https://odoubleg.lasso.io/register/',
  lasso_play_url: 'https://play.google.com/store/apps/details?id=io.lasso.mobile',
  lasso_apple_url: 'https://apps.apple.com/us/app/lasso-mobile/id6453359275',
  lasso_help_url: 'https://intercom.help/lassoio/en/articles/13846566-crew-how-to-app-login-help',
  crew_guide_pdf: '/files/LASSO-Mobile-App-Guide.pdf',
  logo_mark: '/img/logo-mark.png',
  logo_mark_small: '/img/logo-mark-sm.png',
  logo_full: '/img/logo-full.png',
  copyright_year: '2026',
};

module.exports = { pages, settings };
