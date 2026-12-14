import type { LegalDoc } from './types'

// ─────────────────────────────────────────────────────────────
// ENGLISH legal / policy content (source of truth, extracted 1:1
// from the original pages — guarantees zero English regression)
// ─────────────────────────────────────────────────────────────

const COMPANY_LINE = 'Shanghai Keling Information Technology Co., Ltd.'
const ADDRESS_LINE = 'Room 101, Floor 1, No. 2555 Changyang Road, Yangpu District, Shanghai, China'
const CONTACT_EMAIL = 'hello@shanghaimedhealth.com'
export const legalContact = { company: COMPANY_LINE, address: ADDRESS_LINE, email: CONTACT_EMAIL }

export const legalEn: Record<string, LegalDoc> = {
  privacy: {
    title: 'Privacy Policy',
    lastUpdated: 'Last updated: October 12, 2026',
    sections: [
      {
        title: '1. Who we are',
        body: [
          'ShanghaiMed is operated by Shanghai Keling Information Technology Co., Ltd. (上海可玲信息技术有限公司), a limited liability company registered in Shanghai, China, registration number 91310110MAKDNY7H7W. Our registered address is Room 101, Floor 1, No. 2555 Changyang Road, Yangpu District, Shanghai. We provide medical travel coordination and patient navigation services for international patients seeking medical care in Shanghai.',
          'This Privacy Policy explains how we collect, use, disclose and protect personal information, including health-related information, when you use our website (shanghaimedhealth.com) or engage our services. By using the website or our services you agree to this Policy.',
        ],
      },
      {
        title: '2. Information we collect',
        subsections: [
          { sub: 'Identity and contact details', items: ['Your name, email address, phone number, nationality, passport or national ID details (where required for visa or hospital registration), and emergency contact information.'] },
          { sub: 'Health information', items: ['Medical records, reports, images, diagnoses and treatment history that you voluntarily provide to us so we can assess your case and match you with suitable hospitals and specialists. Health information is sensitive personal data and is processed only with your explicit consent.'] },
          { sub: 'Booking and travel information', items: ['Preferred travel dates, accommodation and visa-related details needed to coordinate your visit.'] },
          { sub: 'Payment information', items: ['We do not store full credit or debit card numbers on our servers. Card payments are processed by licensed payment service providers (such as Airwallex and/or PayPal), which comply with the Payment Card Industry Data Security Standard (PCI DSS).'] },
          { sub: 'Technical information', items: ['IP address, browser type, device information and usage data collected through cookies and similar tools to keep the site secure and functional.'] },
        ],
      },
      {
        title: '3. How we use your information',
        items: [
          'Assess your case and match hospitals and specialists;',
          'Schedule appointments, interpretation and on-the-ground accompaniment;',
          'Provide visa-pathway guidance for eligible routine care and the S2 pathway for planned admission, and coordinate travel logistics;',
          'Process service coordination fees and issue invoices;',
          'Communicate with you before, during and after your visit;',
          'Comply with legal, accounting, tax and regulatory obligations.',
        ],
      },
      {
        title: '4. Who we share information with',
        items: [
          'Licensed public hospitals and treating physicians in China who will care for you, strictly on a need-to-know basis;',
          'Licensed payment processors to collect service fees;',
          'Visa, travel and accommodation providers where necessary to arrange your visit;',
          'Professional advisors and government authorities where required by Chinese or applicable law.',
        ],
        closing: 'We do not sell your personal information. We do not share your information with third parties for marketing purposes.',
      },
      {
        title: '5. International data transfer',
        body: ['To deliver our services your information is transferred to and processed in mainland China. We use appropriate contractual and technical safeguards to protect information in transit and at rest, in line with applicable data-protection requirements.'],
      },
      {
        title: '6. Data retention',
        body: ['We retain personal and health information for as long as needed to deliver the service and to meet legal, tax, accounting and medical-record retention obligations, after which it is securely deleted or anonymised.'],
      },
      {
        title: '7. Your rights',
        body: ['You may request access to, correction of, or deletion of your personal information (subject to legal retention obligations), and you may withdraw consent to processing at any time by contacting us. We will respond within a reasonable period as required by law.'],
      },
      {
        title: '8. Security',
        body: ['We use administrative, technical and physical safeguards — including encrypted transmission (HTTPS), access controls on a need-to-know basis, and regular security review — to protect your information. No method of transmission or storage is 100% secure, but we take reasonable steps appropriate to the sensitivity of the data.'],
      },
      {
        title: '9. Cookies',
        body: ['We use essential cookies to keep the website working and may use limited analytics cookies to understand how visitors use the site. You can control cookies through your browser settings; disabling essential cookies may affect site functionality.'],
      },
      {
        title: '10. Children',
        body: ['Our services are not directed to children under the age of 18. Information about minors who travel with a patient or are themselves patients is processed only with the consent of a parent or legal guardian.'],
      },
      {
        title: '11. Changes to this Policy',
        body: ['We may update this Policy from time to time. The date at the top of the page shows the most recent update. Material changes will be highlighted on the site.'],
      },
      { title: '12. Contact', contact: true },
    ],
  },

  terms: {
    title: 'Terms of Service',
    lastUpdated: 'Last updated: October 12, 2026',
    sections: [
      {
        title: '1. Who we are',
        body: ['ShanghaiMed is operated by Shanghai Keling Information Technology Co., Ltd. (上海可玲信息技术有限公司), a limited liability company registered in Shanghai, China under registration number 91310110MAKDNY7H7W. ShanghaiMed is a medical travel coordination and patient-navigation service. We are NOT a hospital, clinic or medical institution.'],
      },
      {
        title: '2. Acceptance of terms',
        body: ['By accessing https://shanghaimedhealth.com (the "Website") or engaging ShanghaiMed\u2019s services, including payment of any advance payment or coordination fee, you agree to be bound by these Terms of Service and our Privacy Policy. If you do not agree, please do not use the Website or our services.'],
      },
      {
        title: '3. Our services',
        body: ['ShanghaiMed arranges and coordinates, on your behalf:'],
        items: [
          'Review and professional translation of medical records;',
          'Matching your case with suitable licensed Chinese public hospitals and specialists;',
          'Appointment scheduling and cost estimates;',
          'Visa-pathway guidance and travel/accommodation logistics: tourist-visa or eligible visa-free options for routine care, and S2 planning with hospital invitation/proposed-admission documents only for scheduled surgery, hospitalization or other treatment requiring admission;',
          'Bilingual in-person accompaniment and interpretation during hospital visits;',
          'Post-visit follow-up coordination.',
        ],
      },
      {
        title: '4. Important medical disclaimer',
        callout: 'Important medical disclaimer',
        items: [
          'ShanghaiMed does NOT provide medical diagnosis, treatment, surgery, prescription, testing or any clinical service. All clinical decisions, diagnoses and treatments are made independently by the treating hospital and its licensed physicians under their own responsibility and licences.',
          'Information provided through the Website or our staff is for coordination, planning and general information only and is not a substitute for professional medical advice, diagnosis or treatment from a qualified physician.',
          'Medical outcomes, waiting times, treatment plans and costs cannot be guaranteed. Final diagnoses, treatment plans and fees are determined by the treating hospital after in-person evaluation.',
          'In a medical emergency, call your local emergency services immediately. In mainland China, dial 120 for ambulance and emergency care.',
        ],
      },
      {
        title: '5. Engagement, quotes and payment',
        items: [
          'A written quote and service plan will be provided to you before any payment is due.',
          'An advance payment is required to secure appointments and begin coordination. Specific terms, including the amount and applicable conditions, are detailed in your individual service agreement.',
          'Coordination fees may be paid by the card payment links or international bank transfer methods we provide. Hospital and clinical fees are paid directly to the treating hospital and are never collected or held by ShanghaiMed.',
          'Invoices are issued by Shanghai Keling Information Technology Co., Ltd. in accordance with Chinese law.',
        ],
      },
      {
        title: '6. Your responsibilities',
        items: [
          'Provide accurate, complete and genuine information, medical records and identity/visa documents;',
          'Obtain the required visa or confirm that you meet every condition for applicable visa-free entry, and hold valid travel documents for entry to China; obtain suitable travel and/or medical insurance as you consider appropriate;',
          'Make your own decisions, in consultation with your treating physicians, about whether to proceed with any treatment recommended by a hospital;',
          'Pay hospital charges and your own travel, accommodation and living costs directly;',
          'Comply with the laws of the People\u2019s Republic of China and the rules of the hospitals you visit.',
        ],
      },
      {
        title: '7. Service availability and conduct',
        body: ['We may decline or discontinue service in the event of unsafe, unlawful, abusive or fraudulent conduct, or where a request is outside our coordination scope — for example requests to source controlled substances, prescription-only medication or medical devices, or requests to facilitate unlicensed clinical activity.'],
      },
      {
        title: '8. Cancellation and rescheduling',
        body: ['Cancellation and rescheduling terms are detailed in your individual service agreement. You should confirm travel bookings only after hospital appointments are confirmed in writing by ShanghaiMed.'],
      },
      {
        title: '9. Intellectual property',
        body: ['Website content, branding, materials and service documents belong to Shanghai Keling Information Technology Co., Ltd. and may not be copied, reproduced or redistributed without our prior written permission.'],
      },
      {
        title: '10. Third-party links and hospital websites',
        body: ['The Website may contain links to third-party websites, including hospitals and travel providers. We are not responsible for the content, accuracy or practices of third-party sites. Linked services are provided by independent third parties under their own terms.'],
      },
      {
        title: '11. Limitation of liability',
        items: [
          'To the maximum extent permitted by applicable law, Shanghai Keling Information Technology Co., Ltd.\u2019s total aggregate liability in connection with our coordination service is limited to the coordination fees actually paid by you to us.',
          'We are not liable for clinical outcomes, or for any acts or omissions of hospitals, physicians, visa authorities, airlines, hotels or other third parties.',
          'We are not liable for force majeure events (including but not limited to natural disasters, epidemics, government action, transport disruption or civil unrest) that prevent or delay service delivery.',
          'We are not liable for indirect, consequential or punitive losses, including loss of profit, loss of opportunity or emotional distress.',
          'Nothing in these Terms excludes liability that cannot be excluded under applicable law, including liability for death or personal injury caused by our negligence, fraud, or any other liability that cannot be limited by law.',
        ],
      },
      {
        title: '12. Indemnity',
        body: ['You agree to indemnify ShanghaiMed against losses, claims or liabilities arising from your own breach of these Terms, your provision of false or misleading information, or your decisions regarding clinical treatment or travel.'],
      },
      {
        title: '13. Governing law and language',
        body: ['These Terms are governed by the laws of the People\u2019s Republic of China. This English version is provided for your convenience; in the event of any inconsistency, the Chinese-language version will prevail to the extent required by applicable law.'],
      },
      {
        title: '14. Dispute resolution',
        body: ['The parties will first attempt to resolve any dispute through good-faith negotiation within 30 days of written notice. If unresolved, disputes shall be submitted to the competent People\u2019s Court in Yangpu District, Shanghai, China (or such other court with statutory jurisdiction at the election of the plaintiff).'],
      },
      {
        title: '15. Changes to these Terms',
        body: ['We may update these Terms from time to time. The version published on the Website on the date you engage our services applies to that engagement. Continued use of the Website after changes are posted constitutes acceptance of the updated Terms.'],
      },
      { title: '16. Contact', contact: true },
    ],
  },

  refund: {
    title: 'Refund Policy',
    lastUpdated: 'Last updated: December 14, 2026',
    sections: [
      {
        title: '1. Our commitment to transparency',
        body: [
          'We believe you should know exactly what you\'re paying for — and what happens if things don\'t go as planned — before you commit to anything.',
          'Here\'s how our process works:',
        ],
        items: [
          'You receive a plan of the services we will provide on your medical trip, a hospital recommendation, and an itemised cost estimate — before any payment is requested.',
          'An advance payment is only required after you review and confirm your plan in writing.',
          'Your individual service agreement — including the advance payment amount, scope of services, and specific refund terms — is prepared and signed before any payment is made.',
          'Hospital and clinical fees are always paid directly to the treating hospital. ShanghaiMed does not collect or hold medical fees.',
        ],
      },
      {
        title: '2. General refund principles',
        body: [
          'We approach refunds fairly and transparently. One principle applies across all situations: the value of coordination work actually completed and demonstrable, plus third-party costs actually incurred and non-recoverable, is deducted; the remaining balance is refunded.',
          'Coordination work is valued against the service scope and pricing set out in your service agreement — not against our internal cost. If the agreed coordination work has been delivered in full, the coordination fee has been earned in full.',
          'Coordination begins when we first perform coordination work on your behalf — for example, translating your medical records, contacting a hospital, or scheduling an appointment.',
        ],
        table: {
          headers: ['Situation', 'Refund approach'],
          rows: [
            { cells: ['If you cancel before coordination begins', 'If you cancel in writing within 48 hours of paying the advance, AND no appointment has yet been submitted to the hospital on your behalf, the advance payment is fully refunded, minus payment-processing fees (typically 2–4%). After that window, or once an appointment has been submitted, the row below applies.'] },
            { cells: ['If you cancel after coordination begins', 'The value of coordination work actually completed and demonstrable — appointment scheduling, medical-record translation, hospital liaison, administrative coordination — is deducted, together with third-party costs actually incurred and non-recoverable. The remaining balance is refunded, with an itemised breakdown.'] },
            { cells: ['If the hospital declines your case', 'If the hospital declines before coordination begins, the advance payment is fully refunded, minus payment-processing fees. If the hospital declines after the agreed coordination work has been delivered, the coordination service fee is non-refundable — medical acceptance decisions rest with the treating hospital, not with ShanghaiMed. Third-party costs not yet incurred are refunded and itemised.'] },
            { cells: ['If your visa is denied', 'Neither party is at fault. Third-party commitments already locked in on your behalf (e.g., special transport, pre-booked appointments) are charged at actual cost, and the value of coordination work actually completed is deducted. The remaining balance is refunded.'] },
            { cells: ['Force majeure', 'Natural disasters, epidemics, government travel restrictions and similar events beyond either party\'s control are handled under the same principle: third-party costs at actual cost, the value of coordination work actually completed deducted, and the remaining balance refunded.'] },
          ],
        },
      },
      {
        title: '3. Non-refundable third-party commitments',
        body: [
          'Some services require us to secure bookings with third-party providers in advance. Once these are locked in, the associated costs are non-refundable, because the third party has reserved resources on your behalf. These include:',
        ],
        items: [
          'Special medical transport or accessible vehicles arranged specifically for your visit;',
          'Pre-booked diagnostic or laboratory appointments with limited slots;',
          'Any other third-party commitment that requires advance booking and is clearly itemised in your service agreement.',
        ],
        closing: 'These items are always disclosed in your individual service agreement before payment. You will see exactly which line items are non-refundable before you sign.',
      },
      {
        title: '4. Your individual service agreement governs',
        body: [
          'The principles above reflect our general approach. Your specific refund terms — including the advance payment amount, refundable and non-refundable items, timelines, and applicable conditions — are detailed in your individual service agreement.',
          'This agreement is:',
        ],
        items: [
          'Prepared and sent to you for review before any payment is due;',
          'Signed by both parties before coordination begins.',
        ],
        closing: 'In the event of any difference between this general policy and your signed service agreement, the service agreement prevails.',
      },
      {
        title: '5. How to request a refund',
        body: [
          'To request a refund, contact us in writing via email at hello@shanghaimedhealth.com or through your dedicated WhatsApp support channel. Please include:',
        ],
        items: [
          'Your full name and booking reference;',
          'The reason for the refund request;',
          'Any relevant supporting documents (e.g., visa denial notice, medical assessment).',
        ],
        closing: 'We acknowledge refund requests within 2 business days and process approved refunds within 5 business days.',
      },
      { title: '6. Contact', contact: true },
    ],
  },
}
