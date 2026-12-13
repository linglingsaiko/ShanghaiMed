'use client'

import React from 'react'
import Link from 'next/link'
import Image from 'next/image'
import { ArrowRight, CheckCircle } from 'lucide-react'
import Button from '../ui/Button'
import { events } from '@/lib/analytics'
import { useLanguage } from '@/contexts/LanguageContext'

const Hero: React.FC = () => {
  const { t, localePath } = useLanguage()

  const stats = [
    t('hero.badge1'),
    t('hero.badge2'),
    t('hero.badge3'),
  ]

  return (
    <section className="relative min-h-screen flex items-center overflow-hidden">
      {/* Background Image */}
      <div className="absolute inset-0">
        <Image
          src="/images/hero_b1_no_text_frameless.jpg"
          alt="Shanghai Medical"
          fill
          className="object-cover"
          style={{ objectPosition: "center 20%" }}
          priority
        />
      </div>

      {/* Gradient overlay for text readability */}
      <div 
        className="absolute inset-0 z-[1] pointer-events-none"
        style={{ background: 'linear-gradient(to left, rgba(0,0,0,0.55) 0%, rgba(0,0,0,0.3) 30%, rgba(0,0,0,0.08) 50%, transparent 65%)' }}
      />

      {/* Content - Right-aligned for corridor empty space */}
      <div className="absolute right-0 bottom-0 z-20 w-full px-4 pb-6 md:px-0 md:right-[5%] md:w-[40%]">
        <div className="max-w-xl">
          {/* Main Headline - Two lines */}
          <h1 
            className="text-2xl sm:text-3xl md:text-3xl lg:text-4xl xl:text-5xl font-bold text-white leading-tight mb-4 text-right"
            style={{ textShadow: '0 2px 12px rgba(0, 0, 0, 0.9), 0 0 30px rgba(0, 0, 0, 0.4)' }}
          >
            {t('hero.title')}
            <br />
            <span className="text-white">{t('hero.titleHighlight')}</span>
          </h1>

          {/* CTA Button - Right-aligned */}
          <div className="mb-4 flex justify-end">
            <Link
              href={localePath('/free-consultation')}
              className="inline-flex items-center gap-2 px-6 py-3 md:px-8 md:py-4 bg-white text-primary font-bold text-base md:text-lg rounded-full shadow-[0_4px_24px_rgba(0,0,0,0.35)] hover:bg-gray-100 hover:shadow-[0_6px_28px_rgba(0,0,0,0.45)] hover:-translate-y-0.5 transition-all duration-300 whitespace-nowrap"
            >
              {t('hero.cta')}
              <ArrowRight className="w-4 h-4 md:w-5 md:h-5" />
            </Link>
          </div>

          {/* Trust Badges - Right-aligned */}
          <div className="flex flex-col items-end md:flex-row md:justify-end gap-3">
            {stats.map((stat, index) => (
              <div
                key={index}
                className="flex items-center gap-2 px-4 py-2 rounded-full whitespace-nowrap bg-black/20 backdrop-blur-[2px]"
              >
                <CheckCircle className="w-3.5 h-3.5 text-white/80 flex-shrink-0" />
                <span 
                  className="text-sm sm:text-base font-bold text-white/90"
                  style={{ textShadow: '0 1px 6px rgba(0, 0, 0, 0.8)' }}
                >{stat}</span>
              </div>
            ))}
          </div>
        </div>
      </div>

    </section>
  )
}

export default Hero
