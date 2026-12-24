
/**
 * ============================================================
 * 3SVK ECOSYSTEM PLATFORM
 * B2B LEAD ENRICHMENT & AUTOMATED VERIFICATION FUNNEL
 * File: workflow.gs
 * Platform: Google Sheets + Google Apps Script
 * ============================================================
 *
 * FEATURES:
 * 1. Data normalization and validation
 * 2. Email and domain extraction
 * 3. Duplicate detection
 * 4. Deterministic lead-fit scoring (0-100)
 * 5. Automatic lead routing
 * 6. Quota management
 * 7. LockService concurrency protection
 * 8. Exponential retry helper
 * 9. Execution logging
 * 10. Privacy-safe certificate mapping
 */

// ============================================================
// 1. CONFIGURATION
// ============================================================

const CONFIG = {
  RAW: "Raw_Sample_Leads",
  MASTER: "Leads_Master",
  CLEAN: "Clean_Leads",
  REVIEW: "Review_Needed",
  LOGS: "Run_Logs",

  MAX_DAILY_RUNS: 100,
  LOCK_TIMEOUT_MS: 30000,
  MAX_RETRIES: 3,
  BASE_RETRY_DELAY_MS: 1000
};

const FREE_EMAIL_DOMAINS = [
  "gmail.com",
  "yahoo.com",
  "outlook.com",
  "hotmail.com",
  "rediffmail.com"
];

const CLEAN_HEADERS = [
  "Lead_ID",
  "Company_Name",
  "Contact_Name",
  "Normalized_Email",
  "Root_Domain",
  "Organization_Type",
  "Team_Size",
  "Automation_Readiness",
  "Lead_Score",
  "Lead_Tier",
  "Routing_Tag",
  "Status"
];

const REVIEW_HEADERS = [
  "Lead_ID",
  "Company_Name",
  "Email",
  "Issue_Type",
  "Issue_Description",
  "Review_Status"
];

const LOG_HEADERS = [
  "Timestamp",
  "Run_ID",
  "Records_Processed",
  "Clean_Count",
  "Review_Count",
  "Error_Count",
  "Execution_Status",
  "Message"
];


// ============================================================
// 2. SPREADSHEET UTILITIES
// ============================================================

function getSpreadsheet() {
  const ss = SpreadsheetApp.getActiveSpreadsheet();

  if (!ss) {
    throw new Error("No active Google Spreadsheet found.");
  }

  return ss;
}

function getSheet(name) {
  const sheet = getSpreadsheet().getSheetByName(name);

  if (!sheet) {
    throw new Error("Required sheet not found: " + name);
  }

  return sheet;
}

function getOrCreateSheet(name) {
  const ss = getSpreadsheet();

  return ss.getSheetByName(name) || ss.insertSheet(name);
}

function readSheetRecords(sheetName) {
  const sheet = getSheet(sheetName);
  const values = sheet.getDataRange().getValues();

  if (values.length < 2) {
    return [];
  }

  const headers = values[0].map(header =>
    String(header).trim()
  );

  return values.slice(1)
    .filter(row => row.some(value => value !== ""))
    .map(row => {
      const record = {};

      headers.forEach((header, index) => {
        record[header] = row[index];
      });

      return record;
    });
}

function getField(record, possibleNames) {
  for (const name of possibleNames) {
    if (
      Object.prototype.hasOwnProperty.call(record, name) &&
      record[name] !== "" &&
      record[name] !== null &&
      record[name] !== undefined
    ) {
      return record[name];
    }
  }

  return "";
}

function cleanText(value) {
  if (value === null || value === undefined) {
    return "";
  }

  return String(value)
    .trim()
    .replace(/\s+/g, " ");
}

function normalizeEmail(value) {
  return cleanText(value).toLowerCase();
}

function normalizeCompanyName(value) {
  return cleanText(value)
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, "")
    .replace(/\s+/g, " ")
    .trim();
}


// ============================================================
// 3. EMAIL VALIDATION
// ============================================================

function validateEmail(email) {
  if (!email) return false;

  const pattern =
    /^[a-z0-9.!#$%&'*+/=?^_`{|}~-]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i;

  return pattern.test(email);
}

function isFreeEmailDomain(email) {
  const domain = email.split("@")[1] || "";

  return FREE_EMAIL_DOMAINS.includes(domain);
}


// ============================================================
// 4. WEBSITE AND DOMAIN EXTRACTION
// ============================================================

function extractHost(value) {
  let url = cleanText(value).toLowerCase();

  if (!url) return "";

  // Support Markdown hyperlinks:
  // [https://example.test](https://example.test)

  const markdownMatch = url.match(
    /^\[([^\]]+)\]\((https?:\/\/[^)]+)\)$/
  );

  if (markdownMatch) {
    url = markdownMatch[2];
  }

  // Remove protocol.
  url = url.replace(/^https?:\/\//, "");

  // Remove path, query and fragment.
  url = url.split("/")[0];
  url = url.split("?")[0];
  url = url.split("#")[0];

  // Remove port and www.
  url = url.split(":")[0];
  url = url.replace(/^www\./, "");
  url = url.replace(/\.$/, "");

  if (!/^[a-z0-9.-]+$/.test(url)) {
    return "";
  }

  if (url.startsWith(".") || url.endsWith(".")) {
    return "";
  }

  if (url.includes("..")) {
    return "";
  }

  return url;
}

function extractRootDomain(value) {
  const host = extractHost(value);

  if (!host) return "";

  const parts = host.split(".");

  if (parts.length < 2) return "";

  // Common multi-part public suffixes.
  const multiPartSuffixes = [
    "co.uk",
    "org.uk",
    "com.au",
    "co.in",
    "com.br",
    "co.nz"
  ];

  const lastTwo = parts.slice(-2).join(".");

  if (
    multiPartSuffixes.includes(lastTwo) &&
    parts.length >= 3
  ) {
    return parts.slice(-3).join(".");
  }

  return lastTwo;
}


// ============================================================
// 5. DATA NORMALIZATION AND VALIDATION
// ============================================================

function normalizeLead(record) {
  const company = cleanText(record.Company_Name);
  const contact = cleanText(record.Contact_Name);
  const email = normalizeEmail(record.Email);
  const website = cleanText(record.Website);

  const websiteDomain = extractRootDomain(website);

  const emailDomain = email.includes("@")
    ? email.split("@")[1]
    : "";

  // Never use free-email providers as company domains.
  const rootDomain = websiteDomain ||
    (isFreeEmailDomain(email) ? "" : emailDomain);

  const organizationType = cleanText(
    record.Organization_Type
  );

  const readiness = cleanText(
    record.Automation_Readiness
  ).toLowerCase();

  const teamSizeRaw = cleanText(record.Team_Size);
  const teamSize = Number(teamSizeRaw);

  const issues = [];

  if (!company) {
    issues.push("MISSING_COMPANY_NAME");
  }

  if (!email) {
    issues.push("MISSING_EMAIL");
  } else if (!validateEmail(email)) {
    issues.push("INVALID_EMAIL");
  }

  if (website && !websiteDomain) {
    issues.push("INVALID_WEBSITE");
  }

  if (!rootDomain) {
    issues.push("MISSING_BUSINESS_DOMAIN");
  }

  if (
    teamSizeRaw === "" ||
    !Number.isFinite(teamSize) ||
    teamSize < 0
  ) {
    issues.push("INVALID_TEAM_SIZE");
  }

  if (!organizationType) {
    issues.push("MISSING_ORGANIZATION_TYPE");
  }

  if (!["low", "medium", "high"].includes(readiness)) {
    issues.push("INVALID_AUTOMATION_READINESS");
  }

  return {
    leadId: cleanText(record.Lead_ID),
    company: company,
    contact: contact,
    email: email,
    website: website,
    rootDomain: rootDomain,
    companyKey: normalizeCompanyName(company),
    organizationType: organizationType,
    teamSize: teamSize,
    readiness: readiness,
    issues: issues
  };
}


// ============================================================
// 6. MASTER DATA AND DUPLICATE DETECTION
// ============================================================

function normalizeMasterRecord(record) {
  const email = normalizeEmail(
    getField(record, [
      "Normalized_Email",
      "Email",
      "Contact_Email"
    ])
  );

  const company = cleanText(
    getField(record, [
      "Company_Name",
      "Company",
      "Organization_Name"
    ])
  );

  const companyKey = normalizeCompanyName(
    getField(record, [
      "Company_Key"
    ]) || company
  );

  let domain = cleanText(
    getField(record, [
      "Root_Domain",
      "Domain"
    ])
  ).toLowerCase();

  if (!domain) {
    domain = extractRootDomain(
      getField(record, [
        "Website",
        "Company_Website"
      ])
    );
  }

  return {
    email: email,
    companyKey: companyKey,
    rootDomain: domain
  };
}

function checkDuplicate(lead, masterRecords, batchRecords) {

  // Check existing Leads_Master records.

  for (const record of masterRecords) {
    const master = normalizeMasterRecord(record);

    if (
      lead.email &&
      master.email &&
      lead.email === master.email
    ) {
      return {
        duplicate: true,
        type: "EXISTING_EMAIL_DUPLICATE",
        message: "Email already exists in Leads_Master."
      };
    }

    if (
      lead.rootDomain &&
      master.rootDomain &&
      lead.companyKey &&
      master.companyKey &&
      lead.rootDomain === master.rootDomain &&
      lead.companyKey === master.companyKey
    ) {
      return {
        duplicate: true,
        type: "EXISTING_COMPANY_DUPLICATE",
        message: "Company and domain already exist in Leads_Master."
      };
    }
  }

  // Check records already accepted in this pipeline run.

  for (const previous of batchRecords) {

    if (lead.email === previous.email) {
      return {
        duplicate: true,
        type: lead.companyKey === previous.companyKey
          ? "BATCH_EMAIL_DUPLICATE"
          : "EMAIL_CONFLICT",
        message: "Email matches another incoming record."
      };
    }

    if (
      lead.rootDomain &&
      lead.rootDomain === previous.rootDomain &&
      lead.companyKey &&
      lead.companyKey === previous.companyKey
    ) {
      return {
        duplicate: true,
        type: "BATCH_COMPANY_DUPLICATE",
        message: "Company and domain already exist in this batch."
      };
    }
  }

  return { duplicate: false };
}


// ============================================================
// 7. DETERMINISTIC LEAD-FIT SCORING
// ============================================================

function calculateLeadScore(lead) {
  let score = 0;

  const type = lead.organizationType.toLowerCase();

  // Organization type: maximum 30 points.

  if (["edtech", "college", "training"].includes(type)) {
    score += 30;
  } else if (["saas", "msme"].includes(type)) {
    score += 25;
  } else {
    score += 10;
  }

  // Team size: maximum 30 points.

  if (lead.teamSize >= 100) {
    score += 30;
  } else if (lead.teamSize >= 50) {
    score += 25;
  } else if (lead.teamSize >= 20) {
    score += 20;
  } else if (lead.teamSize >= 10) {
    score += 15;
  } else {
    score += 5;
  }

  // Automation readiness: maximum 40 points.

  if (lead.readiness === "high") {
    score += 40;
  } else if (lead.readiness === "medium") {
    score += 25;
  } else if (lead.readiness === "low") {
    score += 10;
  }

  return Math.max(0, Math.min(100, score));
}

function assignLeadTier(score) {
  if (score >= 75) return "High_Fit";
  if (score >= 50) return "Medium_Fit";

  return "Low_Fit";
}


// ============================================================
// 8. WORKFLOW ROUTING
// ============================================================

function assignRoutingTag(organizationType) {
  const type = cleanText(organizationType).toLowerCase();

  if (["training", "workshop"].includes(type)) {
    return "Workshop_Sponsor";
  }

  if (["saas", "msme"].includes(type)) {
    return "Workflow_Audit";
  }

  if (["edtech", "college"].includes(type)) {
    return "Partner_Referral";
  }

  return "Manual_Review";
}

function routeLead(
  lead,
  cleanRows,
  reviewRows,
  masterRecords,
  batchRecords
) {

  // Invalid or incomplete records go to Review_Needed.

  if (lead.issues.length > 0) {
    reviewRows.push([
      lead.leadId,
      lead.company,
      lead.email,
      "DATA_VALIDATION",
      lead.issues.join(", "),
      "Pending"
    ]);

    return;
  }

  // Check for duplicates.

  const duplicateResult = checkDuplicate(
    lead,
    masterRecords,
    batchRecords
  );

  if (duplicateResult.duplicate) {
    reviewRows.push([
      lead.leadId,
      lead.company,
      lead.email,
      duplicateResult.type,
      duplicateResult.message,
      "Pending"
    ]);

    return;
  }

  // Calculate score and routing information.

  const score = calculateLeadScore(lead);
  const tier = assignLeadTier(score);

  const routingTag = assignRoutingTag(
    lead.organizationType
  );

  // Store valid lead.

  cleanRows.push([
    lead.leadId,
    lead.company,
    lead.contact,
    lead.email,
    lead.rootDomain,
    lead.organizationType,
    lead.teamSize,
    lead.readiness,
    score,
    tier,
    routingTag,
    "Validated"
  ]);

  batchRecords.push(lead);
}


// ============================================================
// 9. OUTPUT SHEET MANAGEMENT
// ============================================================

function writeRows(sheetName, headers, rows) {
  const sheet = getOrCreateSheet(sheetName);

  sheet.clearContents();

  sheet.getRange(1, 1, 1, headers.length)
    .setValues([headers]);

  if (rows.length > 0) {
    sheet.getRange(
      2,
      1,
      rows.length,
      headers.length
    ).setValues(rows);
  }

  sheet.setFrozenRows(1);
}


// ============================================================
// 10. DAILY QUOTA MANAGEMENT
// ============================================================

function checkDailyQuota() {
  const properties =
    PropertiesService.getScriptProperties();

  const today = Utilities.formatDate(
    new Date(),
    Session.getScriptTimeZone(),
    "yyyy-MM-dd"
  );

  const storedDate = properties.getProperty("RUN_DATE");

  let count = Number(
    properties.getProperty("DAILY_RUN_COUNT") || 0
  );

  if (storedDate !== today) {
    count = 0;

    properties.setProperty("RUN_DATE", today);
    properties.setProperty("DAILY_RUN_COUNT", "0");
  }

  const limit = Number(
    properties.getProperty("MAX_DAILY_RUNS") ||
    CONFIG.MAX_DAILY_RUNS
  );

  if (count >= limit) {
    throw new Error("Daily workflow run limit reached.");
  }

  properties.setProperty(
    "DAILY_RUN_COUNT",
    String(count + 1)
  );
}


// ============================================================
// 11. EXTERNAL REQUEST RETRY WITH BACKOFF
// ============================================================

function fetchWithRetry(url, options) {
  let lastError;

  for (
    let attempt = 0;
    attempt < CONFIG.MAX_RETRIES;
    attempt++
  ) {

    try {
      const requestOptions = Object.assign(
        {},
        options || {},
        { muteHttpExceptions: true }
      );

      const response = UrlFetchApp.fetch(
        url,
        requestOptions
      );

      const status = response.getResponseCode();

      if (status >= 200 && status < 300) {
        return response;
      }

      lastError = new Error("HTTP status: " + status);

      // Do not retry ordinary client errors.
      if (status >= 400 && status < 500 && status !== 429) {
        throw lastError;
      }

    } catch (error) {
      lastError = error;

      if (
        error.message.startsWith("HTTP status:") &&
        !error.message.includes("429")
      ) {
        const status = Number(
          error.message.replace("HTTP status: ", "")
        );

        if (status >= 400 && status < 500 && status !== 429) {
          throw error;
        }
      }
    }

    if (attempt < CONFIG.MAX_RETRIES - 1) {
      const delay =
        CONFIG.BASE_RETRY_DELAY_MS *
        Math.pow(2, attempt);

      Utilities.sleep(delay);
    }
  }

  throw new Error(
    "External request failed after retries: " +
    (lastError ? lastError.message : "Unknown error")
  );
}


// ============================================================
// 12. SECURE CONFIGURATION
// ============================================================

function getSecureConfiguration(key) {
  return PropertiesService
    .getScriptProperties()
    .getProperty(key);
}

/*
To configure an external API:

1. Open Apps Script Project Settings.
2. Find Script Properties.
3. Add API_URL or API_KEY.
4. Read them using getSecureConfiguration().

Never hardcode API keys or secrets in this file.

No external API is required for the sample pipeline.
*/


// ============================================================
// 13. PRIVACY-SAFE CERTIFICATE MAPPING
// ============================================================

function toPublicCertificateRecord(internalRecord) {

  // Only approved public certificate fields are exposed.
  // Internal partner and lead information stays separate.

  return {
    certificateId: cleanText(
      internalRecord.Certificate_ID
    ),

    holderDisplayName: cleanText(
      internalRecord.Holder_Display_Name
    ),

    issueDate: cleanText(
      internalRecord.Issue_Date
    ),

    verificationStatus: cleanText(
      internalRecord.Verification_Status
    )
  };
}


// ============================================================
// 14. EXECUTION LOGGING
// ============================================================

function logExecution(
  runId,
  processed,
  cleanCount,
  reviewCount,
  errorCount,
  status,
  message
) {
  const sheet = getOrCreateSheet(CONFIG.LOGS);

  if (sheet.getLastRow() === 0) {
    sheet.getRange(1, 1, 1, LOG_HEADERS.length)
      .setValues([LOG_HEADERS]);

    sheet.setFrozenRows(1);
  }

  sheet.appendRow([
    new Date(),
    runId,
    processed,
    cleanCount,
    reviewCount,
    errorCount,
    status,
    message
  ]);
}


// ============================================================
// 15. MAIN AUTOMATION PIPELINE
// ============================================================

function runTestPipeline() {

  const lock = LockService.getScriptLock();

  const runId = Utilities.getUuid();

  let processed = 0;
  let cleanRows = [];
  let reviewRows = [];
  let errorCount = 0;
  let lockAcquired = false;

  try {

    // Prevent simultaneous execution.

    lockAcquired = lock.tryLock(
      CONFIG.LOCK_TIMEOUT_MS
    );

    if (!lockAcquired) {
      throw new Error(
        "Another workflow execution is in progress."
      );
    }

    // Apply daily execution limit.

    checkDailyQuota();

    // Read incoming and existing records.

    const rawRecords = readSheetRecords(CONFIG.RAW);

    const masterRecords = readSheetRecords(
      CONFIG.MASTER
    );

    const batchRecords = [];

    processed = rawRecords.length;

    // Process every incoming lead.

    rawRecords.forEach(record => {

      try {
        const lead = normalizeLead(record);

        routeLead(
          lead,
          cleanRows,
          reviewRows,
          masterRecords,
          batchRecords
        );

      } catch (error) {

        errorCount++;

        reviewRows.push([
          cleanText(record.Lead_ID),
          cleanText(record.Company_Name),
          normalizeEmail(record.Email),
          "PROCESSING_ERROR",
          error.message,
          "Pending"
        ]);
      }
    });

    // Write the processed records.

    writeRows(
      CONFIG.CLEAN,
      CLEAN_HEADERS,
      cleanRows
    );

    writeRows(
      CONFIG.REVIEW,
      REVIEW_HEADERS,
      reviewRows
    );

    // Record successful execution.

    logExecution(
      runId,
      processed,
      cleanRows.length,
      reviewRows.length,
      errorCount,
      "SUCCESS",
      "Pipeline completed successfully."
    );

    Logger.log("========== PIPELINE REPORT ==========");
    Logger.log("Run ID: " + runId);
    Logger.log("Records processed: " + processed);
    Logger.log("Clean leads: " + cleanRows.length);
    Logger.log("Review records: " + reviewRows.length);
    Logger.log("Processing errors: " + errorCount);
    Logger.log("Execution status: SUCCESS");

  } catch (error) {

    errorCount++;

    logExecution(
      runId,
      processed,
      cleanRows.length,
      reviewRows.length,
      errorCount,
      "FAILED",
      error.message
    );

    Logger.log("PIPELINE FAILED: " + error.message);

    throw error;

  } finally {

    if (lockAcquired) {
      lock.releaseLock();
    }
  }
}


// ============================================================
// 16. DIAGNOSTIC FUNCTION
// ============================================================

function diagnoseSpreadsheet() {
  const ss = getSpreadsheet();

  Logger.log("===== DIAGNOSTIC REPORT =====");
  Logger.log("Spreadsheet: " + ss.getName());
  Logger.log("Spreadsheet ID: " + ss.getId());

  const names = [
    CONFIG.RAW,
    CONFIG.MASTER,
    CONFIG.CLEAN,
    CONFIG.REVIEW,
    CONFIG.LOGS
  ];

  names.forEach(name => {
    const sheet = ss.getSheetByName(name);

    if (!sheet) {
      Logger.log(name + ": MISSING");
    } else {
      Logger.log(
        name +
        " | Rows: " + sheet.getLastRow() +
        " | Columns: " + sheet.getLastColumn()
      );
    }
  });

  const records = readSheetRecords(CONFIG.RAW);

  Logger.log("Raw records found: " + records.length);
}
