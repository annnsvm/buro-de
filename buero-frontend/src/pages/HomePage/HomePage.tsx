import {
  CallToAction,
  Club,
  Faq,
  Hero,
  LearningLoop,
  Pain,
  PlatformPreview,
  Teachers,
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
      {/* Курс пояснює, клуб дає з ким говорити - відповідь на біль, з якої почалася сторінка. */}
      <Club />
      {/* Картка словника живе всередині кроку «Повторюй», тож окремий блок тут зайвий. */}
      <LearningLoop />
      <Teachers />
      <WhatYouGet />
      <Faq />
      <CallToAction />
    </div>
  );
};

export default HomePage;
