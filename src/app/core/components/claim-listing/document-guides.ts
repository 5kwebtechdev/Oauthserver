export const dialCodes: Record<string, string> = {
  "India": "+91",
  "United States": "+1",
  "United Arab Emirates": "+971",
  "Canada": "+1",
  "Malaysia": "+60",
  "South Africa": "+27",
  "Sri Lanka": "+94",
  "United Kingdom": "+44",
  "Australia": "+61",
  "Singapore": "+65",
  "Indonesia": "+62"
};

export interface DocumentGuide {
  heading: string;
  intro: string;
  upload: string;
  notice: string;
  description: string;
  options: Record<string, string[]>;
}

export const documentGuides: Record<string, DocumentGuide> = {
  "tutor": {
    "heading": "Upload a government ID",
    "intro": "It should show the name on this listing.",
    "upload": "Upload your ID",
    "notice": "Your document is safe with us",
    "description": "We use it only to verify your name. It won't be shared with anyone, and we delete it once verification is done.",
    "options": {
      "India": ["Aadhaar card", "PAN card", "Driving license", "Passport"],
      "United States": ["Driver’s license", "State ID card", "Passport"],
      "United Arab Emirates": ["Emirates ID", "Driving licence", "Passport"],
      "Canada": ["Driver’s licence", "Provincial or territorial ID card", "Passport"],
      "Malaysia": ["MyKad", "Driving licence", "Passport"],
      "South Africa": ["Smart ID card or green ID book", "Driving licence", "Passport"],
      "Sri Lanka": ["National Identity Card (NIC)", "Driving licence", "Passport"],
      "United Kingdom": ["Driving licence", "Passport"],
      "Australia": ["Driver licence", "State photo or proof of age card", "Passport"],
      "Singapore": ["NRIC", "Driving licence", "Passport"],
      "Indonesia": ["KTP (e-KTP)", "Driving licence (SIM)", "Passport"]
    }
  },
  "academy": {
    "heading": "Upload academy documents",
    "intro": "Upload a document showing your academy name or its operating address.",
    "upload": "Upload a document",
    "notice": "How your document is used",
    "description": "We check your academy name or address. More proof of authorization may be requested.",
    "options": {
      "India": ["Rent / lease agreement", "Utility bill for premises", "Business registration / Udyam certificate", "Academy fee receipt / invoice"],
      "United States": ["Rent / lease agreement", "Utility bill for premises", "Business registration / local licence", "Academy fee receipt / invoice"],
      "United Arab Emirates": ["Rent / lease agreement", "Utility bill for premises", "Trade / professional licence", "Academy fee receipt / invoice"],
      "Canada": ["Rent / lease agreement", "Utility bill for premises", "Business registration / licence", "Academy fee receipt / invoice"],
      "Malaysia": ["Rent / lease agreement", "Utility bill for premises", "SSM registration / business licence", "Academy fee receipt / invoice"],
      "South Africa": ["Rent / lease agreement", "Utility bill for premises", "Business registration / licence", "Academy fee receipt / invoice"],
      "Sri Lanka": ["Rent / lease agreement", "Utility bill for premises", "Business registration certificate", "Academy fee receipt / invoice"],
      "United Kingdom": ["Rent / lease agreement", "Utility bill for premises", "Business registration / licence", "Academy fee receipt / invoice"],
      "Australia": ["Rent / lease agreement", "Utility bill for premises", "ABN / business name registration", "Academy fee receipt / invoice"],
      "Singapore": ["Rent / lease agreement", "Utility bill for premises", "ACRA business registration", "Academy fee receipt / invoice"],
      "Indonesia": ["Rent / lease agreement", "Utility bill for premises", "NIB / business licence", "Academy fee receipt / invoice"]
    }
  },
  "counselor": {
    "heading": "Upload a government ID",
    "intro": "Use your personal government ID showing your name as listed on the counselor profile.",
    "upload": "Upload your ID",
    "notice": "Your document is safe with us",
    "description": "We use it only to verify your name. It won't be shared with anyone, and we delete it once verification is done.",
    "options": {
      "India": ["Aadhaar card", "PAN card", "Driving license", "Passport"],
      "United States": ["Driver’s license", "State ID card", "Passport"],
      "United Arab Emirates": ["Emirates ID", "Driving licence", "Passport"],
      "Canada": ["Driver’s licence", "Provincial or territorial ID card", "Passport"],
      "Malaysia": ["MyKad", "Driving licence", "Passport"],
      "South Africa": ["Smart ID card or green ID book", "Driving licence", "Passport"],
      "Sri Lanka": ["National Identity Card (NIC)", "Driving licence", "Passport"],
      "United Kingdom": ["Driving licence", "Passport"],
      "Australia": ["Driver licence", "State photo or proof of age card", "Passport"],
      "Singapore": ["NRIC", "Driving licence", "Passport"],
      "Indonesia": ["KTP (e-KTP)", "Driving licence (SIM)", "Passport"]
    }
  },
  "event": {
    "heading": "Verify organizer ownership",
    "intro": "Share proof that you are the organizer or have access to manage this event.",
    "upload": "Upload file",
    "notice": "How your evidence is used",
    "description": "We review evidence of organizer linked with the events/workshop. Public posters alone may not establish ownership, further proof may be requested.",
    "options": {
      "India": ["Organizer event webpage", "Event poster or brochure (with organizer name)", "Venue booking confirmation", "Ticketing / registration dashboard"]
    }
  },
  "store": {
    "heading": "Verify your store name",
    "intro": "Choose one document showing your store name and business address.",
    "upload": "Upload store document",
    "notice": "How we verify your store",
    "description": "We check the store name on the document against your listing. We may request more proof if required.",
    "options": {
      "India": ["Shop registration / trade licence", "GST registration certificate", "Udyam registration certificate", "Rent / lease agreement", "Utility bill for premises"],
      "United States": ["Rent / lease agreement", "Utility bill for premises", "Business registration / local licence"],
      "United Arab Emirates": ["Rent / lease agreement", "Utility bill for premises", "Trade / commercial licence"],
      "Canada": ["Rent / lease agreement", "Utility bill for premises", "Business registration / licence"],
      "Malaysia": ["Rent / lease agreement", "Utility bill for premises", "SSM registration / business licence"],
      "South Africa": ["Rent / lease agreement", "Utility bill for premises", "Business registration / licence"],
      "Sri Lanka": ["Rent / lease agreement", "Utility bill for premises", "Business registration / trade licence"],
      "United Kingdom": ["Rent / lease agreement", "Utility bill for premises", "Business registration / licence"],
      "Australia": ["Rent / lease agreement", "Utility bill for premises", "ABN / business name registration"],
      "Singapore": ["Rent / lease agreement", "Utility bill for premises", "ACRA business registration"],
      "Indonesia": ["Rent / lease agreement", "Utility bill for premises", "NIB / business licence"]
    }
  },
  "hostel": {
    "heading": "Verify PG / hostel ownership",
    "intro": "Choose a document showing the PG / hostel name and property address.",
    "upload": "Upload your document",
    "notice": "How we review your proof",
    "description": "We check the property name or address against this listing. We may ask for evidence you can manage it.",
    "options": {
      "India": ["Rent / lease agreement", "Electricity / water bill", "Registration / trade licence"],
      "United States": ["Rent / lease agreement", "Electricity / water bill", "Business / lodging licence"],
      "United Arab Emirates": ["Rent / lease agreement", "Electricity / water bill", "Trade / accommodation licence"],
      "Canada": ["Rent / lease agreement", "Electricity / water bill", "Business / accommodation licence"],
      "Malaysia": ["Rent / lease agreement", "Electricity / water bill", "Business / lodging licence"],
      "South Africa": ["Rent / lease agreement", "Electricity / water bill", "Business / accommodation licence"],
      "Sri Lanka": ["Rent / lease agreement", "Electricity / water bill", "Business / accommodation registration"],
      "United Kingdom": ["Rent / lease agreement", "Electricity / water bill", "Business / accommodation registration"],
      "Australia": ["Rent / lease agreement", "Electricity / water bill", "ABN / accommodation business registration"],
      "Singapore": ["Rent / lease agreement", "Electricity / water bill", "ACRA business registration"],
      "Indonesia": ["Rent / lease agreement", "Electricity / water bill", "NIB / accommodation business licence"]
    }
  }
};
