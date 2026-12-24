/**
 * The Recruiting page's words that its HTML, its structured data and its
 * Markdown companion share. Each answer states what Duna does today
 * (docs/product/recruiting.md).
 */
export const recruitingTitle = "College volleyball recruiting";
export const recruitingDescription =
  "Put up a recruiting page, list the colleges you want, and see when coaches may contact you. Free for players, clubs and college coaches.";

export const recruitingFaqs = [
  {
    question: "What does it cost?",
    answer:
      "Nothing. Recruiting is free for players, families, clubs and college coaches.",
  },
  {
    question: "Who can see a player's page?",
    answer:
      "College accounts that a person at Duna has confirmed, once the page is up. For a player under 18, a verified parent or guardian puts it up and decides what it shows. It can be paused at any time.",
  },
  {
    question: "Does Duna show who marked me?",
    answer:
      "You always see how many colleges are interested. A college's name appears once the rules let it write to your class, unless that coach chose to keep the mark private.",
  },
  {
    question: "Can a coach message a player through Duna?",
    answer:
      "Duna shows a coach the club's recruiting contact. A family's own email or phone appears only if the family shares it, and only once the rules allow messages to that class.",
  },
  {
    question: "Where do the contact dates come from?",
    answer:
      "From the associations' own calendars and guides, linked under each answer. Duna AI looks for changes twice a week, and a person reads each one before a date changes here. The college's compliance office has the last word.",
  },
  {
    question: "Can more than one coach from a college join?",
    answer:
      "Yes. A new coach can ask to join the college's account, or start a separate one, for example for the men's or the beach program.",
  },
] as const;
