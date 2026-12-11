import {
  CallToAction,
  Faq,
  Hero,
  LearningLoop,
  Pain,
  PlatformPreview,
  QuizDemo,
  Teachers,
  VocabularyDemo,
  WhatYouGet,
  WhyBuro,
} from '@/features/landing';

import React from 'react';

const HomePage: React.FC = () => {
  return (
    <div aria-label="Home Page">
      <Hero />
      <Pain />
      {/* Діма's story answers the fear Pain just named, so it comes before the benefits. */}
      <PlatformPreview />
      <WhyBuro />
      <LearningLoop />
      <VocabularyDemo />
      <QuizDemo />
      <Teachers />
      <WhatYouGet />
      <Faq />
      <CallToAction />
    </div>
  );
};

export default HomePage;
