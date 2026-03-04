import 'dotenv/config';
import { connectDB, disconnectDB } from '../config/db';
import { Profile } from '../models/Profile';
import { logger } from '../utils/logger';

const DAVID_PROFILE = {
  fullName: 'David Ariyo',
  email: 'davidariyo109@gmail.com',
  phone: '+234 903-6184-863',
  location: 'Lagos, Nigeria',
  linkedinUrl: 'https://linkedin.com/in/david-ariyo',
  githubUrl: 'https://github.com/david-ariyo',
  portfolioUrl: 'https://davidariyo.dev',
  cvText: `David Ariyo — Full Stack Developer
Lagos, Nigeria | davidariyo109@gmail.com | +234 903-6184-863

SUMMARY
Experienced Full Stack Developer with 3 years of hands-on experience building production-grade web applications using the MERN stack. Passionate about creating performant, scalable software solutions. Proven track record of delivering full-cycle projects from ideation to deployment.

SKILLS
Frontend: React.js, Next.js, TypeScript, JavaScript, Tailwind CSS, HTML5, CSS3
Backend: Node.js, Express.js, REST APIs, WebSocket, JWT Authentication
Database: MongoDB, Mongoose, Redis
Cloud & DevOps: AWS (EC2, S3, Lambda), Git, GitHub Actions, Docker basics
Testing: Jest, Playwright, React Testing Library
Tools: Figma, Postman, VS Code

EXPERIENCE
Full Stack Developer | Freelance | 2022 – Present
- Built 10+ production web applications for clients using React, Next.js, and Node.js
- Developed RESTful APIs serving thousands of daily requests with Express.js and MongoDB
- Implemented real-time features using WebSocket and Socket.io
- Integrated third-party APIs (payment gateways, SMS, email services)
- Deployed applications on AWS EC2 and configured CI/CD pipelines

Junior Developer | Tech Startup, Lagos | 2021 – 2022
- Contributed to a SaaS dashboard built with React and Node.js
- Built reusable UI component library with Tailwind CSS
- Optimized database queries reducing response time by 40%

EDUCATION
B.Sc Computer Science — Lagos State University (2021)

PROJECTS
- Job Application AI Agent: Autonomous job application bot using Playwright, Claude AI, Next.js
- E-Commerce Platform: Full MERN stack with Stripe integration, 500+ daily users
- Real-time Chat App: WebSocket-based chat with JWT auth and MongoDB storage`,
  skills: [
    'React.js', 'Next.js', 'Node.js', 'Express.js', 'MongoDB',
    'JavaScript', 'TypeScript', 'Tailwind CSS', 'REST APIs',
    'WebSocket', 'JWT', 'AWS', 'Git', 'Playwright', 'Jest',
    'HTML5', 'CSS3', 'Socket.io', 'Redis', 'Docker',
  ],
  targetRoles: [
    'Full Stack Developer',
    'MERN Stack Developer',
    'Frontend Developer',
    'Backend Developer',
    'Software Engineer',
    'React Developer',
    'Node.js Developer',
  ],
  targetLocations: ['Remote', 'Lagos', 'Nigeria', 'UK', 'Canada', 'USA'],
  experienceYears: 3,
  salaryMin: 60000,
  blacklistedCompanies: [],
  preferRemote: true,
  minMatchScore: 70,
  isActive: true,
};

async function seed() {
  await connectDB();
  logger.info('Seeding profile data...');

  try {
    const existing = await Profile.findOne({ email: DAVID_PROFILE.email });
    if (existing) {
      await Profile.findByIdAndUpdate(existing._id, DAVID_PROFILE);
      logger.info('✅ Profile updated for David Ariyo');
    } else {
      await Profile.create(DAVID_PROFILE);
      logger.info('✅ Profile created for David Ariyo');
    }
  } catch (err: any) {
    logger.error('Seed failed:', err.message);
    throw err;
  } finally {
    await disconnectDB();
  }
}

seed().catch((err) => {
  logger.error('Fatal seed error:', err);
  process.exit(1);
});
