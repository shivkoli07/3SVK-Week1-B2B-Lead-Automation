# 3SVK B2B Lead Enrichment & Automated Verification Funnel

**Internship:** AI Automation & Workflow Engineering  
**Organization:** 3SVK Ecosystem Platform  
**Week:** 1  
**Deliverable:** `workflow.gs`  
**Technology:** Google Sheets, Google Apps Script, JavaScript

## 1. Project Overview

The B2B Lead Enrichment & Automated Verification Funnel is an automation module developed using Google Apps Script and Google Sheets.

The system processes incoming B2B organization records, normalizes company and contact information, validates email addresses, extracts business domains, identifies duplicate records, calculates deterministic lead-fit scores, and automatically routes records into appropriate spreadsheet tabs.

The objective is to create a reusable and maintainable workflow that supports future partner integrations, technical workshops, business workflow audits, and ecosystem sponsorship activities.

## 2. Technology Stack

- Google Sheets – Structured data storage and workflow output.
- Google Apps Script – Automation and processing engine.
- JavaScript – Validation, normalization, scoring, and routing logic.
- PropertiesService – Secure configuration and execution counters.
- LockService – Concurrent execution protection.
- UrlFetchApp – External request handling with retry support.

## 3. System Architecture

The workflow follows this processing sequence:

1. Read incoming records from `Raw_Sample_Leads`.
2. Read existing organization records from `Leads_Master`.
3. Normalize company names, contact names, and email addresses.
4. Validate required fields and email formats.
5. Extract business root domains.
6. Detect existing and incoming duplicate records.
7. Calculate organization-fit scores.
8. Assign lead tiers and workflow routing tags.
9. Write validated records to `Clean_Leads`.
10. Route invalid, incomplete, and duplicate records to `Review_Needed`.
11. Record execution details in `Run_Logs`.

## 4. Spreadsheet Structure

| Sheet | Purpose |
|---|---|
| Raw_Sample_Leads | Incoming synthetic B2B records |
| Leads_Master | Existing organization records |
| Clean_Leads | Validated and scored records |
| Review_Needed | Invalid, incomplete, and duplicate records |
| Run_Logs | Execution history and processing statistics |

## 5. Data Normalization and Validation

The normalization module performs:

- Removal of leading and trailing whitespace.
- Standardization of company names.
- Lowercase email normalization.
- Email format validation.
- Website hostname and root-domain extraction.
- Handling of common multi-part domain suffixes.
- Exclusion of free-email providers from business-domain identification.
- Validation of organization type, team size, and automation readiness.

Synthetic `.test` domains are supported for demonstration and testing.

## 6. Deduplication Logic

The system performs two levels of duplicate detection.

**Existing record comparison:**
- Matches normalized email addresses against `Leads_Master`.
- Matches organization names and root domains together.

**Incoming batch comparison:**
- Detects repeated email addresses.
- Identifies email conflicts between different organizations.
- Detects repeated company and domain combinations.

Duplicate and conflicting records are routed to `Review_Needed` instead of being accepted as new clean leads.

## 7. Revenue-Fit Scoring

A transparent deterministic scoring model calculates a score between 0 and 100.

| Evaluation criterion | Maximum points |
|---|---:|
| Organization type | 30 |
| Team size | 30 |
| Automation readiness | 40 |
| **Total** | **100** |

### Lead Tiers

- High_Fit: Score of 75 or above.
- Medium_Fit: Score from 50 to 74.
- Low_Fit: Score below 50.

### Workflow Routing Tags

| Organization category | Routing tag |
|---|---|
| Training / Workshop | Workshop_Sponsor |
| SaaS / MSME | Workflow_Audit |
| EdTech / College | Partner_Referral |
| Other | Manual_Review |

The scoring model is rule-based and intended for prioritization, not automatic commercial decisions.

## 8. Resilience and Quota Management

The workflow incorporates:

- LockService to prevent concurrent pipeline execution.
- PropertiesService to maintain daily execution counters.
- A configurable application-level daily run limit.
- Try/catch error handling.
- Exponential backoff for retryable external requests.
- Execution status and error logging.

The external request helper supports retry handling for HTTP rate limits and server errors. External lookups are optional and are not required for the sample pipeline.

## 9. Privacy and Certificate Verification Separation

Internal partner and referral information is kept separate from public certificate verification data.

The `toPublicCertificateRecord()` helper exposes only approved certificate fields:

- Certificate ID
- Public display name
- Issue date
- Verification status

Private email addresses, phone numbers, and internal contact information are excluded from the public certificate mapping.

## 10. Testing and Verification

The `runTestPipeline()` function acts as the main test runner.

The sample dataset contains 20 synthetic B2B records covering:

- Valid organization records.
- Duplicate email addresses.
- Duplicate organization records.
- Invalid email formats.
- Missing company names.
- Missing email addresses.
- Free-email providers.
- Different organization categories.
- Different team sizes and automation-readiness levels.

The pipeline produces three primary outputs: clean records, review records, and execution logs.

## 11. Security and Compliance

- Uses synthetic or anonymized demonstration data.
- Does not require hardcoded API credentials.
- Supports secure configuration through Script Properties.
- Does not scrape gated websites.
- Does not expose internal lead contact information through public certificate mapping.
- Uses deterministic processing rules for transparent evaluation.

## 12. Main Deliverable

**Primary source file:** `workflow.gs`

**Main execution function:** `runTestPipeline()`

**Diagnostic function:** `diagnoseSpreadsheet()`

**Platform:** Google Apps Script integrated with Google Sheets.

---

Developed as part of the Week 1 AI Automation & Workflow Engineering internship task at 3SVK Ecosystem Platform.
