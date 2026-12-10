import type { Metadata } from 'next'
import { headers } from 'next/headers'
import { isValidLocale } from '@/lib/i18n'
import './globals.css'
import Header from '@/components/Header'
import Footer from '@/components/Footer'
import WhatsAppFloat from '@/components/WhatsAppFloat'
import AgentChat from '@/components/AgentChat'
import { LanguageProvider } from '@/contexts/LanguageContext'
import HtmlLangDirSetter from '@/components/HtmlLangDirSetter'
import WebsiteAnalytics from '@/components/WebsiteAnalytics'

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || 'https://shanghaimedhealth.com'

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: 'ShanghaiMed - World-Class Medical Care in Shanghai',
    template: '%s | ShanghaiMed',
  },
  description:
    'Independent, ISPN nurse-founded medical concierge for international patients in Shanghai. Case-based hospital and specialist matching across suitable Shanghai Grade 3A public hospitals and suitable private hospitals — medical records, visa support, airport pickup, bilingual nurse accompaniment, insurance coordination, and post-treatment follow-up. Transparent pricing: free initial online consultation via WhatsApp, on-site escort from $50/hour, concierge packages from $500. No hospital commissions. English, Chinese, Japanese, plus interpreter network for Arabic, Russian, Malay, Indonesian, and more.',
  keywords: [
    'Shanghai medical tourism',
    'free initial online consultation Shanghai',
    'China healthcare',
    'international hospitals Shanghai',
    'Grade 3A hospitals Shanghai',
    'bilingual medical concierge',
    'medical travel China',
    'Shanghai hospitals',
    'ISPN nurses',
    'insurance support Shanghai',
    'specialist matching Shanghai',
  ],
  authors: [{ name: 'ShanghaiMed' }],
  creator: 'ShanghaiMed',
  openGraph: {
    type: 'website',
    locale: 'en_US',
    url: siteUrl,
    siteName: 'ShanghaiMed',
    title: 'ShanghaiMed - World-Class Medical Care in Shanghai',
    description:
      'Free initial online consultation via WhatsApp, hospital escort from $50/hour (standalone or add-on), and concierge packages from $500. Case-based recommendations across suitable Shanghai Grade 3A public and private hospitals; listed hospitals are representative examples, not a fixed network. English-Chinese & Japanese-Chinese medical interpretation, insurance support, optional 24/7 on-site coordination (not emergency medical care).',
    images: [
      {
        url: '/og-image.png',
        width: 1200,
        height: 630,
        alt: 'ShanghaiMed - International Medical Services',
      },
    ],
  },
  twitter: {
    card: 'summary_large_image',
    title: 'ShanghaiMed - World-Class Medical Care in Shanghai',
    description:
      'Free initial online consultation via WhatsApp, hospital escort from $50/hour (standalone or add-on), and concierge packages from $500. Transparent pricing, insurance support, EN/ZH & JA/ZH medical interpretation.',
    images: ['/og-image.png'],
  },
  alternates: {
    languages: {
      en: `${siteUrl}/`,
      ja: `${siteUrl}/ja`,
      ar: `${siteUrl}/ar`,
      ru: `${siteUrl}/ru`,
      mn: `${siteUrl}/mn`,
      ms: `${siteUrl}/ms`,
      id: `${siteUrl}/id`,
    },
  },
  robots: {
    index: true,
    follow: true,
    googleBot: {
      index: true,
      follow: true,
      'max-video-preview': -1,
      'max-image-preview': 'large',
      'max-snippet': -1,
    },
  },
  other: {
    'llms-txt': '/llms.txt',
  },
}

export default function RootLayout({
  children,
}: {
  children: React.ReactNode
}) {
  const localeHeader = headers().get('x-shanghaimed-locale')
  const lang = localeHeader && isValidLocale(localeHeader) ? localeHeader : 'en'
  const dir = lang === 'ar' ? 'rtl' : 'ltr'

  return (
    <html lang={lang} dir={dir}>
      <body className="antialiased">
        <LanguageProvider>
          <HtmlLangDirSetter />
          <Header />
          <main dir={dir}>{children}</main>
          <Footer />
          <WhatsAppFloat />
          <AgentChat />
        </LanguageProvider>
        <WebsiteAnalytics />
        
        {/* JSON-LD Structured Data */}
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify({
              '@context': 'https://schema.org',
              '@graph': [
                {
                  '@type': 'MedicalBusiness',
                  name: 'ShanghaiMed',
                  legalName: 'Shanghai Keling Information Technology Co., Ltd.',
                  description: 'Independent nurse-founded medical concierge recommending hospitals based on each patient\'s condition, specialty fit, and practical needs, then coordinating the full care journey. Any suitable Shanghai Grade 3A public hospital may be considered, and suitable private hospitals can also be arranged. Listed hospitals are representative examples, not a complete or fixed network. Services include medical record review, visa support, airport pickup, bilingual nurse accompaniment, in-hospital navigation, insurance coordination, and post-treatment follow-up. Transparent separate concierge fees from hospital costs; no hospital commissions. ISPN-certified founder with 10+ years frontline international patient care.',
                  url: siteUrl,
                  logo: `${siteUrl}/logo.png`,
                  image: `${siteUrl}/og-image.png`,
                  email: 'hello@shanghaimedhealth.com',
                  telephone: '+86 138-1827-4110',
                  foundingDate: '2026',
                  sameAs: [
                    'https://www.youtube.com/@linglingma-r9u6b',
                    'https://wa.me/8613818274110',
                  ],
                  address: {
                    '@type': 'PostalAddress',
                    streetAddress: 'Room 101, Floor 1, No. 2555 Changyang Road',
                    addressLocality: 'Shanghai',
                    addressRegion: 'Yangpu District',
                    postalCode: '200090',
                    addressCountry: 'CN',
                  },
                  areaServed: { '@type': 'Place', name: 'Shanghai, China' },
                  availableLanguage: ['English', 'Chinese', 'Japanese', 'Arabic', 'Russian', 'Mongolian', 'Malay', 'Indonesian'],
                  knowsLanguage: ['en','zh','ja','ar','ru','mn','ms','id'],
                  paymentAccepted: ['Cash', 'Credit Card', 'Wire Transfer', 'WeChat Pay', 'Alipay', 'UnionPay'],
                  ethicsPolicy: 'Concierge fees are separate from medical fees. Patients pay hospitals directly at local public rates. No hospital commissions, no hidden markups.',
                  founder: {
                    '@type': 'Person',
                    name: 'Lingling Ma (Sara)',
                    alternateName: '马玲玲',
                    jobTitle: 'Founder & ISPN-Certified Registered Nurse',
                    url: `${siteUrl}/founder`,
                    hasCredential: [
                      {'@type': 'EducationalOccupationalCredential', 'credentialCategory': 'certification', 'name': 'ISPN — International Standards for Professional Nurses'},
                      {'@type': 'EducationalOccupationalCredential', 'credentialCategory': 'certification', 'name': 'JLPT N1 — Japanese Language Proficiency Test'},
                    ],
                    knowsLanguage: ['zh','en','ja'],
                  },
                  contactPoint: {
                    '@type': 'ContactPoint',
                    contactType: 'customer service',
                    availableLanguage: ['English', 'Chinese', 'Japanese', 'Arabic', 'Russian', 'Mongolian', 'Malay', 'Indonesian'],
                    url: `${siteUrl}/free-consultation`,
                    email: 'hello@shanghaimedhealth.com',
                  },
                  medicalSpecialty: [
                    'Neurosurgery', 'Dermatology', 'PediatricSurgery', 'Hematology',
                    'Endocrinology', 'Ophthalmology', 'Urology', 'Cardiovascular',
                    'Gastroenterology', 'ReproductiveMedicine', 'TCM',
                    'Orthopedics', 'Obstetrics', 'Dentistry', 'PlasticSurgery',
                    'GeriatricMedicine', 'RehabilitationMedicine',
                  ],
                  knowsAbout: [
                    { '@type': 'Hospital', name: 'Huashan Hospital (Fudan University)', medicalSpecialty: ['Neurosurgery', 'Dermatology', 'InfectiousDisease'], description: 'Ranked #1 in dermatology and neurosurgery nationwide; 24 international insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Children\'s Hospital of Fudan University', medicalSpecialty: ['Neonatology', 'PediatricSurgery', 'CriticalCareMedicine'], description: 'Leading center for neonatal care and pediatric rare diseases; 23 insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Ruijin Hospital (SJTU)', medicalSpecialty: ['Hematology', 'Endocrinology', 'Burns'], description: 'Pioneer in CAR-T therapy and bone marrow transplantation; 21 insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shanghai General Hospital (Shanghai Jiao Tong University School of Medicine)', medicalSpecialty: ['Ophthalmology', 'Urology', 'ENT'], description: 'Affiliated with Shanghai Jiao Tong University School of Medicine; ophthalmology and urology departments.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Zhongshan Hospital (Fudan University)', medicalSpecialty: ['GeneralSurgery', 'Gastroenterology', 'Cardiovascular', 'LiverSurgery', 'Hepatology'], description: 'Top cardiovascular and liver surgery center (Liver Cancer Institute); dedicated international patient facilities.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Renji Hospital (SJTU)', medicalSpecialty: ['Gastroenterology', 'Hepatology', 'LiverTransplant', 'ReproductiveMedicine', 'Rheumatology'], description: 'Leading gastroenterology, hepatology and liver transplant center; 20 insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Longhua Hospital (Shanghai Univ. of TCM)', medicalSpecialty: ['TCM', 'TCMOncology', 'IntegrativeMedicine', 'Acupuncture'], description: 'Premier TCM hospital and designated medical tourism pilot; integrative TCM-Western hepatology and oncology; 16 insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Changhai Hospital (Naval Medical University, formerly Second Military Medical University)', description: 'Representative hospital option within the Naval Medical University system; listing does not imply an organizational or contractual relationship with ShanghaiMed.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Changzheng Hospital (Naval Medical University, formerly Second Military Medical University)', description: 'Representative hospital option within the Naval Medical University system; listing does not imply an organizational or contractual relationship with ShanghaiMed.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Eastern Hepatobiliary Surgery Hospital (Naval Medical University, formerly Second Military Medical University)', description: 'Representative hospital option within the Naval Medical University system; listing does not imply an organizational or contractual relationship with ShanghaiMed.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shuguang Hospital (Shanghai Univ. of TCM)', medicalSpecialty: ['TCM', 'IntegrativeMedicine', 'TCMHepatology', 'Nephrology'], description: 'Integrative TCM-Western hospital; strong hepatology and TCM internal medicine departments.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Yueyang Hospital (Shanghai Univ. of TCM)', medicalSpecialty: ['TCM', 'Acupuncture', 'Tuina', 'Rehabilitation'], description: 'Integrative TCM hospital specializing in acupuncture, tuina massage, and rehabilitation.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Fudan University Shanghai Cancer Center', medicalSpecialty: ['Oncology', 'SurgicalOncology', 'RadiationOncology', 'MedicalOncology'], description: 'Top oncology center in China; multidisciplinary cancer treatment.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shanghai Eye & ENT Hospital (Fudan University)', medicalSpecialty: ['Ophthalmology', 'Otolaryngology', 'HeadAndNeckSurgery'], description: 'Top eye and ENT hospital in China; high volume of international patients.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'International Peace Maternity & Child Health Hospital (China Welfare Institute; Shanghai Jiao Tong University School of Medicine)', medicalSpecialty: ['ReproductiveMedicine', 'Obstetrics', 'Gynecology'], description: 'A China Welfare Institute hospital and an affiliated hospital of Shanghai Jiao Tong University School of Medicine; high-risk pregnancy and fetal medicine; 8 insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shanghai Children\'s Medical Center (SJTU)', medicalSpecialty: ['PediatricCardiacSurgery', 'PediatricHematologyOncology'], description: 'Top pediatric cardiac surgery center in China.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shanghai Sixth People\'s Hospital (Shanghai Jiao Tong University School of Medicine)', medicalSpecialty: ['Orthopedics', 'Endocrinology', 'SportsMedicine'], description: 'Affiliated with Shanghai Jiao Tong University School of Medicine; limb replantation since 1963; 12 insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shanghai First Maternity & Infant Hospital (Tongji University Affiliated Obstetrics and Gynecology Hospital)', medicalSpecialty: ['Obstetrics', 'FetalMedicine', 'ReproductiveMedicine'], description: 'Affiliated with Tongji University and officially second-named Tongji University Affiliated Obstetrics and Gynecology Hospital.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Xinhua Hospital (SJTU)', medicalSpecialty: ['Pediatrics', 'Dermatology', 'GeneralSurgery'], description: 'Leading pediatric and general surgery center; 15 insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Huadong Hospital (Fudan University)', medicalSpecialty: ['GeriatricMedicine', 'RehabilitationMedicine', 'ClinicalNutrition'], description: 'Premier geriatric medicine and health screening center; 12 insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shanghai Ninth People\'s Hospital (SJTU)', medicalSpecialty: ['Dentistry', 'PlasticSurgery', 'OralMaxillofacialSurgery'], description: 'China\'s #1 dental and plastic surgery hospital; patients from 40+ countries; 8 insurance partners.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Jiahui International Hospital', medicalSpecialty: ['Oncology', 'Cardiology', 'WomenHealth', 'Pediatrics'], description: 'International hospital affiliated with Massachusetts General Hospital; direct billing with major international insurers.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shanghai United Family Hospital', medicalSpecialty: ['FamilyMedicine', 'Pediatrics', 'Obstetrics', 'Emergency'], description: 'International hospital with multilingual services and international insurance support; verify current services and billing arrangements directly with the hospital.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'ParkwayHealth', medicalSpecialty: ['PrimaryCare', 'SpecialtyClinics', 'HealthScreening'], description: 'International clinic network with multiple locations across Shanghai.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'SinoUnited Health', medicalSpecialty: ['PrimaryCare', 'SpecialtyCare', 'Rehabilitation', 'SecondOpinion'], description: 'International clinic with Mayo Clinic collaboration and second opinion services.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shanghai Raffles Hospital', medicalSpecialty: ['FamilyMedicine', 'SpecialtyCare', 'HealthScreening'], description: 'International hospital part of Raffles Medical Group.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                    { '@type': 'Hospital', name: 'Shanghai Seventh People\'s Hospital', medicalSpecialty: ['TCM', 'IntegrativeMedicine', 'Hepatology', 'Oncology'], description: 'Grade 3A hospital with strong integrative TCM-Western hepatology and oncology departments.', address: { '@type': 'PostalAddress', addressLocality: 'Shanghai', addressRegion: 'Shanghai', addressCountry: 'CN' } },
                  ],
                  hasOfferCatalog: {
                    '@type': 'OfferCatalog',
                    name: 'Medical Concierge Services',
                    itemListElement: [
                      {
                        '@type': 'Offer',
                        name: 'On-site Hospital Escort',
                        itemOffered: {
                          '@type': 'Service',
                          name: 'On-site Hospital Escort',
                          serviceType: 'Standalone hourly hospital escort / package add-on',
                          description: '$50/hour on-site hospital escort with English-Chinese medical interpretation (daytime). Available standalone or as an add-on to any concierge package. Includes on-site escort companion, on-site queue/payment/medication pickup assistance, and a check-in message on visit day. Does NOT include appointment scheduling, doctor matching, airport pickup, medical document translation, visa support, insurance pre-authorization, interpretation in languages other than English, or post-visit follow-up — those are covered by concierge packages.',
                        },
                        price: '50',
                        priceCurrency: 'USD',
                        unitCode: 'HUR',
                        availableChannel: {
                          '@type': 'ServiceChannel',
                          serviceUrl: 'https://wa.me/8613818274110',
                        },
                        includesService: [
                          'On-site escort companion at the hospital',
                          'English-Chinese on-site medical interpretation · other languages at additional cost',
                          'On-site queue, payment and medication pickup assistance',
                          'Check-in message on visit day',
                        ],
                      },
                      {
                        '@type': 'Offer',
                        name: 'Free Initial Online Coordination Consultation',
                        itemOffered: {
                          '@type': 'Service',
                          name: 'Free Initial Online Coordination Consultation',
                          serviceType: 'Preliminary online coordination consultation and specialist matching',
                          description: 'Confidential, no-obligation free initial online consultation via WhatsApp, including needs assessment, suitable hospital and specialist recommendations, an estimated medical budget, and insurance guidance. This is not a hospital clinical video consultation and does not replace a physician consultation.',
                        },
                        price: '0',
                        priceCurrency: 'USD',
                        url: `${siteUrl}/free-consultation`,
                        availableChannel: {
                          '@type': 'ServiceChannel',
                          serviceUrl: 'https://wa.me/8613818274110',
                        },
                        includesService: [
                          'Medical needs assessment',
                          'Hospital & specialist recommendations',
                          'Estimated medical budget',
                          'Insurance guidance',
                        ],
                      },
                      {
                        '@type': 'Offer',
                        name: 'Essential Care Concierge',
                        itemOffered: {
                          '@type': 'Service',
                          name: 'Essential Care Concierge',
                          serviceType: 'Medical concierge package',
                          description: '$1,000 / 3 days of on-site nurse accompaniment (daytime). Required for all specialist consultations and medical conditions. Includes complete coordination across appointments, English-Chinese on-site medical interpretation, medical report translation, appointment scheduling, medication pickup & delivery, hospital & specialist matching, local transportation/payment/billing assistance, dedicated WhatsApp support, visa pathway guidance and hospital invitation/admission document coordination when planned admission is required, 30-day post-care remote follow-up, and insurance support including pre-authorization.',
                        },
                        price: '1000',
                        priceCurrency: 'USD',
                        includesService: [
                          '3 full days on-site nurse accompaniment (daytime)',
                          'Airport pickup & drop-off',
                          'Hotel coordination assistance',
                          'English-Chinese on-site medical interpretation',
                          'Medical report translation & summaries',
                          'Doctor appointment scheduling',
                          'Medication pickup & delivery',
                          'Hospital & specialist matching',
                          'Local transportation, navigation & payment/billing assistance',
                          'Dedicated WhatsApp support throughout your stay',
                          'Visa pathway guidance; hospital invitation/admission document coordination when planned admission is required',
                          '30-day post-care remote follow-up',
                          'Insurance support · pre-authorization',
                        ],
                      },
                      {
                        '@type': 'Offer',
                        name: 'Health Checkup Concierge',
                        itemOffered: {
                          '@type': 'Service',
                          name: 'Health Checkup Concierge',
                          serviceType: 'Medical concierge package',
                          description: '$500 / 1 day of on-site nurse accompaniment (daytime). For 1-day health checkup programs only. Includes airport pickup & drop-off, hotel coordination, English-Chinese on-site medical interpretation, health checkup report translation and result explanation, appointment scheduling, medication pickup & delivery, visa pathway guidance, insurance support including pre-authorization, and 30-day post-checkup follow-up.',
                        },
                        price: '500',
                        priceCurrency: 'USD',
                        includesService: [
                          '1 full-day on-site nurse accompaniment (daytime)',
                          'Airport pickup & drop-off',
                          'Hotel coordination assistance',
                          'English-Chinese on-site medical interpretation',
                          'Health checkup report translation & result explanation',
                          'Clinic appointment scheduling',
                          'Medication pickup & delivery',
                          'Hospital & specialist matching',
                          'Local transportation, navigation & payment assistance',
                          'Dedicated WhatsApp support throughout your stay',
                          'Visa pathway guidance; hospital invitation/admission document coordination when planned admission is required',
                          '30-day post-checkup remote follow-up',
                          'Insurance support · pre-authorization',
                        ],
                      },
                      {
                        '@type': 'Offer',
                        name: 'Surgery & Extended Care Concierge',
                        itemOffered: {
                          '@type': 'Service',
                          name: 'Surgery & Extended Care Concierge',
                          serviceType: 'Medical concierge package',
                          description: '$1,650 / 5 days of on-site nurse accompaniment covering pre-op, surgery day, and post-op (daytime). For surgery, inpatient procedures, and extended treatment plans. Includes complete coordination plus surgery-specific support: pre-admission coordination, surgery-day nurse accompaniment, inpatient check-ins, family communication & progress updates, 60-day post-care remote follow-up, and insurance support including pre-authorization and hospital admission deposit coordination.',
                        },
                        price: '1650',
                        priceCurrency: 'USD',
                        includesService: [
                          '5 full days on-site nurse accompaniment (pre-op, surgery day & post-op, daytime)',
                          'Airport pickup & drop-off',
                          'Hotel & extended-stay coordination',
                          'English-Chinese on-site medical interpretation (including surgery-day support)',
                          'Full medical report translation & surgical briefing',
                          'Surgeon appointment & pre-admission scheduling',
                          'Pre-surgery preparation & admission coordination',
                          'Medication pickup & delivery (including post-op prescriptions)',
                          'Hospital & surgeon matching',
                          'Inpatient check-ins during hospital stay',
                          'Local transportation, navigation & payment/billing assistance',
                          'Dedicated WhatsApp support throughout your stay',
                          'S2 hospital invitation/admission document coordination for planned surgery or inpatient care',
                          'Family communication & progress updates',
                          '60-day post-care remote follow-up',
                          'Insurance support · pre-authorization & hospital admission deposit coordination',
                        ],
                      },
                      {
                        '@type': 'Offer',
                        name: 'Additional Companion Hours',
                        itemOffered: {
                          '@type': 'Service',
                          name: 'Additional Companion Hours',
                          serviceType: 'Add-on companion hours',
                          description: 'Additional on-site nurse companion hours beyond the included days of a concierge package, or extension time for the hourly escort. $50/hour, daytime.',
                        },
                        price: '50',
                        priceCurrency: 'USD',
                        unitCode: 'HUR',
                        includesService: [
                          'Additional on-site nurse hours beyond package days or booked escort time',
                          'Available as an add-on to any concierge package or hourly booking',
                        ],
                      },
                      {
                        '@type': 'Offer',
                        name: 'Emergency On-site Support',
                        itemOffered: {
                          '@type': 'Service',
                          name: 'Emergency On-site Support',
                          serviceType: '24/7 emergency on-site medical concierge support',
                          description: '$300 emergency call-out (available 24/7, includes first 4 hours), then $100/hour for additional on-site companion support. For urgent medical situations requiring immediate hospital navigation and coordination. In life-threatening emergencies, call 120 (China ambulance) immediately.',
                        },
                        price: '300',
                        priceCurrency: 'USD',
                        availableChannel: {
                          '@type': 'ServiceChannel',
                          serviceUrl: 'https://wa.me/8613818274110',
                        },
                      },
                    ],
                  },
                },
                {
                  '@type': 'FAQPage',
                  mainEntity: [
                    {
                      '@type': 'Question',
                      name: 'How much does medical treatment cost in Shanghai compared to the US?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: 'Medical procedures in Shanghai cost 50-80% less than in the US. Examples: knee replacement $5,000-$10,000 (US: $30,000-$50,000), cardiac bypass $11,000-$21,000 (US: $80,000-$150,000), MRI scan (3T) $300-$500 (US: $1,200-$3,000), dental implant per tooth $800-$1,200 (US: $4,000-$6,000), IVF cycle $4,200-$6,000 (US: $15,000+), cataract surgery $1,000-$2,000 (US: $3,500-$6,000), executive health screening from $700 (US: $2,500+). ShanghaiMed offers a free initial online consultation via WhatsApp (no obligation), an on-site hospital escort at $50/hour (standalone or add-on, English-Chinese interpretation, daytime), and three concierge packages: Health Checkup Concierge $500/1 day, Essential Care Concierge $1,000/3 days, and Surgery & Extended Care Concierge $1,650/5 days covering pre-op, surgery day, and post-op support. Additional companion hours beyond package days or booked escort time are available at $50/hour. Emergency on-site support is available 24/7 for a $300 call-out (includes first 4 hours), then $100/hour. Japanese-Chinese interpretation is also included in all packages at no extra cost; other languages require an additional interpreter at Shanghai market rates. Hospital and clinic treatment costs (including health checkup packages starting from ~$700) are billed separately at local rates; ShanghaiMed does not charge hospital commissions.',
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Is medical tourism in Shanghai safe for international patients?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: 'Shanghai has Grade 3A hospitals with extensive clinical services and international patient facilities. Representative examples include Huashan Hospital (Fudan University), Ruijin Hospital (SJTU), Zhongshan Hospital (Fudan University), Shanghai Ninth People\'s Hospital (SJTU), and Longhua Hospital (Shanghai University of Traditional Chinese Medicine). Hospitals may use internationally available medical equipment and implant brands; the exact device, manufacturer, and implant model depend on the hospital, department, and procedure and should be confirmed directly with the treating hospital before making a decision.',
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Which hospitals can ShanghaiMed recommend or arrange in Shanghai?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: 'ShanghaiMed recommends hospitals based on your condition, specialty fit, and practical needs, then coordinates the full care journey. Any suitable Grade 3A public hospital in Shanghai may be considered, and suitable private hospitals can also be arranged. The 13 official public medical tourism pilot hospitals are an official reference, not a limit on recommendations. Representative public examples include Huashan Hospital (Fudan University), Children\'s Hospital of Fudan University, Ruijin Hospital (SJTU School of Medicine), Shanghai General Hospital (SJTU School of Medicine), Zhongshan Hospital (Fudan University), Renji Hospital (SJTU), Longhua Hospital (Shanghai University of Traditional Chinese Medicine), International Peace Maternity & Child Health Hospital (China Welfare Institute and SJTU School of Medicine), Shanghai Children\'s Medical Center, Sixth People\'s Hospital (SJTU School of Medicine), First Maternity & Infant Hospital (Tongji University; official second name Tongji University Affiliated Obstetrics and Gynecology Hospital), Xinhua Hospital, Huadong Hospital, and Ninth People\'s Hospital. Options may also include Changhai, Changzheng, and Eastern Hepatobiliary Surgery Hospital within the Naval Medical University system (formerly Second Military Medical University), and Longhua, Shuguang, and Yueyang within the Shanghai University of Traditional Chinese Medicine system. Private examples include Jiahui International Hospital, Shanghai United Family Hospital, ParkwayHealth, SinoUnited Health, and Shanghai Raffles Hospital. These are representative examples, not a complete or fixed list.',
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Do doctors in Shanghai speak English?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: 'English availability varies by hospital, department, and physician and should be confirmed for the specific appointment. To help reduce communication gaps, ShanghaiMed provides professional bilingual medical companions (English-Chinese) who accompany you to appointments, interpret medical terminology, help with hospital paperwork and navigation, and support your understanding of the diagnosis, treatment plan, and medication. Medical documents, treatment plans, and prescriptions included in the agreed service scope are translated into English for your records.',
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Do I need a visa for medical care in China?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: 'The appropriate pathway depends on your care plan. Health checkups, dental care, Traditional Chinese Medicine, routine outpatient visits, follow-up visits, and second opinions may use a tourist visa or an applicable visa-free pathway. Planned surgery, inpatient treatment, or care requiring hospital admission follows the treating hospital invitation letter or intended-admission certificate and S2 pathway. ShanghaiMed offers a free initial online consultation via WhatsApp and assists with pathway guidance and document translation; the treating hospital issues any required medical invitation or admission document. China\'s 240-hour transit visa-free policy covers 57 countries, subject to its eligibility and transit requirements. The M visa is a business visa, not a medical visa. Visa information is current as of 2026-10-25; verify before travel against the latest National Immigration Administration announcement or by calling +86-12367.',
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'What is included in the ShanghaiMed service package?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "ShanghaiMed offers a free no-obligation initial online consultation via WhatsApp, a standalone/add-on on-site hospital escort at $50/hour (daytime, English-Chinese or Japanese-Chinese interpretation included; additional languages arranged at Shanghai market rates), and three concierge packages. Health Checkup Concierge ($500 / 1 day / daytime) is for 1-day health checkup programs only and includes 1 full day of on-site nurse accompaniment, airport pickup & drop-off, hotel coordination, English-Chinese on-site medical interpretation, health checkup report translation with result explanation, appointment scheduling, medication pickup & delivery, insurance support including pre-authorization, and 30-day post-checkup follow-up (13 services total). Essential Care Concierge ($1,000 / 3 days / daytime) is required for all specialist consultations and medical conditions and includes 3 full days of on-site accompaniment, airport pickup & drop-off, hotel coordination, English-Chinese on-site medical interpretation at all appointments, medical report translation, appointment scheduling, medication pickup & delivery, hospital & specialist matching, local transportation/navigation/payment assistance, dedicated WhatsApp support, visa pathway guidance and, only for planned surgery, inpatient treatment, or other care requiring admission, coordination of hospital-issued invitation or intended-admission documents, insurance support including pre-authorization, and 30-day post-treatment follow-up (13 services total). Surgery & Extended Care Concierge ($1,650 / 5 days / daytime) covers pre-op, surgery day, and post-op for surgical and inpatient cases and includes all Essential Care services plus pre-admission coordination, surgery-day nurse accompaniment, inpatient check-ins, family progress updates, 60-day post-care follow-up, and insurance support including pre-authorization and hospital admission deposit coordination (16 services total). English-Chinese and Japanese-Chinese interpretation are included in all packages at no extra cost; other languages (Arabic, Russian, Mongolian, Korean, French, etc.) require an additional interpreter at Shanghai market rates — ask Sara for an exact quote before booking. Family members and your own interpreter are welcome at no extra charge; larger vehicles for larger groups may require an upgrade fee. NOT included (paid directly to providers at local rates): medical fees (doctor consultations, tests, medication, procedures, and health checkup packages starting from ~$700), accommodation, and international flights. Emergency on-site support is available 24/7 at $300 (includes first 4 hours), then $100/hour; in life-threatening emergencies call 120 immediately.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Can I combine medical treatment with tourism in Shanghai?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: 'Absolutely. Shanghai is China\'s most international city, with the Bund waterfront, the 400-year-old Yu Garden, Shanghai Tower (the world\'s 2nd tallest building at 632m), Shanghai Disneyland, and the tree-lined French Concession. Many patients schedule a medical appointment on Day 1-2 and spend the remaining days exploring the city. ShanghaiMed helps integrate medical appointments into your travel itinerary so you do not waste vacation time.',
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'What medical procedures are most popular for medical tourists in Shanghai?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: 'Popular procedures with typical savings versus the US: orthopedic surgery (knee/hip replacement, spine surgery, about 80%, at Sixth People\'s Hospital and Huashan Hospital), plastic surgery (rhinoplasty, facial reconstruction, 70-80%, Ninth People\'s Hospital), dental treatment (implants, crowns, orthodontics, 70-80%, Ninth People\'s Hospital), Traditional Chinese Medicine (acupuncture, herbal therapy, Tuina, 75-80%, Longhua Hospital), cancer treatment (chemotherapy, CAR-T, immunotherapy, 60-80%, Ruijin and Huashan), cardiac surgery (bypass, valve replacement, about 80%, Zhongshan Hospital), fertility treatment (IVF, ICSI, about 75%, Renji and IPMCH), and executive health screening (full-day checkup, about 88%, Huadong Hospital).',
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Can I use my international health insurance?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: 'Yes. Direct billing is available when your insurance plan has a direct-settlement agreement with the treating hospital — this is determined by your insurer and the hospital, not by ShanghaiMed. International insurers operating in China include MSH, Bupa, Cigna, Aetna, AXA, Allianz, AIA, Allianz Care, Ping An Health, ICBC-AXA, Generali, International SOS, and others; acceptance depends on the selected hospital and your policy. Huashan Hospital alone has direct billing with 24 insurance partners; published arrangements at other Grade 3A hospitals vary. ShanghaiMed assists with pre-authorization letters, guarantee-of-payment coordination, and claim documentation. Where direct billing is not available, patients pay the hospital directly and we provide all documentation needed for reimbursement.',
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'What happens after my medical treatment in Shanghai?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: 'ShanghaiMed provides post-treatment follow-up coordination: translated medical records (full discharge summary, test results, and medication list in English), medication guidance on dosage, side effects, and interactions, personalized recovery planning, home-country coordination (sharing your medical records with your primary care physician with your consent), and ongoing support after you return home. Where the treating hospital offers clinical video check-ups, ShanghaiMed can help coordinate them separately; any hospital teleconsultation fee is distinct from the ShanghaiMed coordination service and must be confirmed with the hospital. Follow-up coordination lasts 30 calendar days for Health Checkup Concierge and Essential Care Concierge, and 60 calendar days for Surgery & Extended Care Concierge.',
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'How much does a medical concierge service cost in Shanghai?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "ShanghaiMed offers a free initial online consultation via WhatsApp (no obligation), a standalone/add-on on-site hospital escort at $50/hour (daytime, English-Chinese interpretation; other languages at additional cost), and three concierge packages: $500 for a 1-day Health Checkup Concierge (daytime, for health checkup programs only), $1,000 for a 3-day Essential Care Concierge (daytime, required for all specialist consultations and medical conditions), and $1,650 for a 5-day Surgery & Extended Care Concierge (daytime, required for surgery and inpatient procedures) covering pre-op, surgery day, and post-op support. Additional companion hours beyond package days or booked escort time are available at $50/hour. Emergency on-site support is available 24/7 at $300 call-out (includes first 4 hours), then $100/hour. English-Chinese and Japanese-Chinese interpretation are included in all packages; other languages require an additional interpreter at Shanghai market rates. Medical fees are paid directly to hospitals or clinics — ShanghaiMed does not charge hospital commissions.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Is the initial consultation really free? What does it cover?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "Yes. The initial consultation with Sara via WhatsApp is completely free and carries no obligation. During this conversation, we assess your medical needs, recommend suitable hospitals and specialists, give you a realistic budget estimate for treatment, and explain how insurance works. This is not a hospital clinical video consultation and does not replace a physician diagnosis. This is a decision-stage conversation; on-site services (nurse accompaniment, appointment booking, verbal interpretation) begin once you book an hourly escort or a concierge package.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Can I book just an on-site hospital escort without a full concierge package?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "Yes. On-site hospital escort is available as a standalone service (or as an add-on to any package) at $50/hour, daytime. This is for patients who have already booked their own doctor appointment and only need an English-speaking companion on-site for queues, payment, medication pickup, and basic on-the-spot questions. Interpretation is English-Chinese only (other languages require an interpreter at additional cost). Hourly escort does NOT include appointment scheduling, doctor matching, airport pickup, medical document translation, visa support, insurance pre-authorization, or post-visit follow-up — those are covered by concierge packages.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: "What's included in the $1,000 Essential Care package?",
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "The 3-day Essential Care Concierge package ($1,000 USD) includes 13 concierge services: airport pickup & drop-off; hotel coordination assistance; 3 full days of on-site nurse accompaniment (daytime); English-Chinese on-site medical interpretation during all appointments; medical report translation and summaries; doctor appointment scheduling; medication pickup & delivery; hospital and specialist matching; local transportation, navigation, and payment/billing assistance; dedicated WhatsApp support throughout your stay; visa pathway guidance and, only when planned surgery, inpatient treatment, or other care requiring admission applies, coordination of hospital-issued invitation or intended-admission documents; 30-day post-care remote follow-up; and insurance support including pre-authorization.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Does the concierge fee include medical treatment costs?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "No. ShanghaiMed charges an independent concierge coordination fee. Medical fees — including doctor consultations, diagnostic tests, medication, procedures, and health checkup packages starting from ~$700 — are paid directly to the hospital or clinic at local rates. ShanghaiMed does not mark up medical services and does not receive commissions from hospitals. This separation ensures ShanghaiMed always provides independent, unbiased recommendations.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'How much is a comprehensive health checkup in Shanghai, and what does the $500 Health Checkup Concierge cover?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "Executive health screenings at leading Shanghai Grade 3A hospitals and premium international clinics start from around $700 (compared to $2,500+ in the U.S.), with premium packages ranging up to $1,500+ depending on scope. The $500 Health Checkup Concierge package includes 13 ShanghaiMed concierge services — airport pickup & drop-off, hotel coordination, 1 full day of on-site nurse accompaniment, English-Chinese on-site medical interpretation, health checkup report translation with result explanation, pre-checkup appointment scheduling, medication pickup & delivery, insurance support including pre-authorization, and 30-day post-checkup follow-up. The health checkup fee itself (from ~$700) is paid directly to the clinic at local rates.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Is there a concierge package for surgery or extended treatment in Shanghai?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "Yes. The Surgery & Extended Care Concierge ($1,650 USD / 5 days) covers pre-op preparation, surgery day, and post-op support for surgical and inpatient cases. It includes all 13 services from the Essential Care package (3 days of on-site nurse accompaniment extended to 5 days) plus pre-admission coordination, surgery-day nurse accompaniment, inpatient check-ins during hospital stay, family communication & progress updates, 60-day post-care remote follow-up, and insurance support including pre-authorization and hospital admission deposit coordination — 16 services total. Surgical procedure fees are paid directly to the hospital at local rates — typically 50-80% less than in the US for procedures such as knee replacement ($5,000-$10,000 vs US $30,000-$50,000), cardiac bypass ($11,000-$21,000 vs US $80,000-$150,000), and cataract surgery ($1,000-$2,000 vs US $3,500-$6,000).",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Is emergency or after-hours medical support available?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "Yes. Emergency on-site support is available 24/7 for a $300 call-out fee (includes the first 4 hours), then $100/hour for additional on-site companion support, regardless of daytime or nighttime. In life-threatening emergencies, call 120 (China's national ambulance number) immediately and go to the nearest hospital — Chinese ambulance services operate in Mandarin; we can coordinate hospital communication right after your call.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'What languages are included? Can I get interpretation in another language?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "All packages include English-Chinese on-site medical interpretation. Japanese-Chinese interpretation is also included at no extra cost — just specify Japanese at booking. Through Shanghai's extensive professional interpreter network (one of the most linguistically diverse cities in the world), we can arrange qualified medical interpreters for virtually any language — Arabic, Russian, Mongolian, Malay, Indonesian, Korean, French, Spanish, German, Portuguese, and many others. Interpreter rates depend on language rarity and medical terminology requirements. Tell Sara which language you need during consultation and she will match the right interpreter and quote the exact price before booking.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'What are your booking terms and cancellation policy?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "An advance payment is required to begin coordination. Payment and cancellation terms are outlined in each client's individual service agreement before any payment is due. Cases involving medical emergencies, visa denials, or force majeure are reviewed individually.",
                      },
                    },
                    {
                      '@type': 'Question',
                      name: 'Can I bring family members or my own interpreter?',
                      acceptedAnswer: {
                        '@type': 'Answer',
                        text: "Absolutely. Family members are welcome to accompany you at no extra charge, and you are welcome to bring your own interpreter. Our nurse focuses on medical coordination and hospital navigation regardless of group size. The only exception is if your group requires a larger vehicle (e.g., a minivan for 4+ people); the transportation cost difference may be charged additionally.",
                      },
                    },
                  ],
                },
              ],
            }),
          }}
        />

      </body>
    </html>
  )
}
