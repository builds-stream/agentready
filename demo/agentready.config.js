export default {
  site: { url: 'https://example.com', name: 'Fern Street Bakery', description: 'Fresh sourdough and pastries, baked every morning.', language: 'en' },
  organization: { name: 'Fern Street Bakery' },
  security: { contact: 'security@example.com' },
  feed: true,
  agents: {
    webmcp: true,
    workflows: [{ name: 'Order a cake', steps: ['Open the contact page.', 'Fill in your name and message.', 'Send the form; the bakery replies by email.'] }],
  },
  pages: {
    '/contact.html': { title: 'Contact the bakery', description: 'Order a cake or ask a question.' },
  },
};
