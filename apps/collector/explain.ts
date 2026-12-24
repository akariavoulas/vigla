import { words, type EventV1 } from "../../packages/core/index.js";
type Rule = [RegExp, "certain" | "likely", string, string];
const rules: Rule[] = [
  [
    /^check /,
    "certain",
    "Check failed|The result failed a check|Repeat the check",
    "Αποτυχία ελέγχου|Το αποτέλεσμα απέτυχε στον έλεγχο|Επανάλαβε τον έλεγχο",
  ],
  [
    /^sdk_error /,
    "certain",
    "Recording failed|The recorder hit an error|Check its setup",
    "Διακοπή καταγραφής|Σφάλμα του καταγραφέα|Έλεγξε τη ρύθμιση",
  ],
  [
    /^resource (SCRIPT|LINK) /i,
    "likely",
    "File missing|A saved page may need an old file|Check the last update",
    "Λείπει αρχείο|Μια αποθηκευμένη σελίδα ίσως ζητά παλιό αρχείο|Έλεγξε την τελευταία αλλαγή",
  ],
  [
    /^resource IMG /i,
    "likely",
    "Image did not load|The image may have moved|Open the image directly",
    "Η εικόνα δεν φόρτωσε|Ίσως μετακινήθηκε|Άνοιξε την εικόνα χωριστά",
  ],
  [
    /server 5\d\d/i,
    "certain",
    "Server failed|The service reported an error|Check service health",
    "Αποτυχία υπηρεσίας|Η υπηρεσία ανέφερε σφάλμα|Έλεγξε αν λειτουργεί",
  ],
  [
    /timeout|timed out|etimedout/i,
    "certain",
    "Timed out|The reply took too long|Check response times",
    "Έληξε η αναμονή|Η απάντηση άργησε|Έλεγξε τον χρόνο απόκρισης",
  ],
  [
    /offline|unreachable/i,
    "likely",
    "No connection|The device may be offline|Check its connection",
    "Χωρίς σύνδεση|Η συσκευή ίσως είναι εκτός δικτύου|Έλεγξε τη σύνδεση",
  ],
  [
    /null|undefined/i,
    "likely",
    "Missing value|The app expected more data|Check for empty results",
    "Λείπει τιμή|Η εφαρμογή περίμενε δεδομένα|Έλεγξε για κενά αποτελέσματα",
  ],
  [
    /not a function|not supported/i,
    "likely",
    "Action unavailable|This version may lack a feature|Test the same version",
    "Μη διαθέσιμη ενέργεια|Ίσως λείπει δυνατότητα από αυτή την έκδοση|Δοκίμασε την ίδια έκδοση",
  ],
  [
    /quota/i,
    "likely",
    "Save failed|Storage may be full|Check free space",
    "Η αποθήκευση απέτυχε|Ίσως γέμισε ο χώρος|Έλεγξε τον διαθέσιμο χώρο",
  ],
  [
    /out of memory|heap/i,
    "likely",
    "App ran out of room|Memory demand may be high|Check memory usage",
    "Η μνήμη εξαντλήθηκε|Ίσως αυξήθηκαν οι ανάγκες μνήμης|Έλεγξε τη χρήση μνήμης",
  ],
  [
    /eacces|(?:permission|access) denied|not permission|notallowederror|forbidden|unauthorized/i,
    "likely",
    "Access denied|Permission may be missing|Check access rights",
    "Άρνηση πρόσβασης|Ίσως λείπει άδεια|Έλεγξε τα δικαιώματα",
  ],
  [
    /json|unexpected token/i,
    "likely",
    "Unreadable data|The reply may have the wrong format|Check the reply format",
    "Δυσανάγνωστα δεδομένα|Η μορφή ίσως είναι λάθος|Έλεγξε τη μορφή απάντησης",
  ],
  [
    /module_not_found|cannot find module/i,
    "likely",
    "Part missing|Installation may be incomplete|Check installed files",
    "Λείπει τμήμα|Πιθανή ατελής εγκατάσταση|Έλεγξε τα εγκατεστημένα αρχεία",
  ],
  [
    /enoent|missing file|file (?:missing|not found)/i,
    "likely",
    "File unavailable|A file may have moved|Check its location",
    "Μη διαθέσιμο αρχείο|Το αρχείο ίσως μετακινήθηκε|Έλεγξε τη θέση του",
  ],
  [
    /database.*(?:refused|econnrefused)/i,
    "likely",
    "Data unavailable|The database refused access|Check the database service",
    "Μη διαθέσιμα δεδομένα|Η βάση αρνήθηκε σύνδεση|Έλεγξε την υπηρεσία της βάσης",
  ],
  [
    /econnrefused|connection refused/i,
    "likely",
    "Connection refused|The service may be stopped|Check that it is running",
    "Η σύνδεση απορρίφθηκε|Ίσως σταμάτησε η υπηρεσία|Έλεγξε αν λειτουργεί",
  ],
  [
    /eaddrinuse|port in use/i,
    "likely",
    "Start failed|Another program may be using the same address|Check for a second copy",
    "Αποτυχία εκκίνησης|Άλλο πρόγραμμα ίσως χρησιμοποιεί την ίδια διεύθυνση|Έλεγξε για δεύτερο αντίγραφο",
  ],
  [
    /certificate|cert_has_expired/i,
    "likely",
    "Secure connection failed|The certificate may be invalid|Check its expiry date",
    "Αποτυχία ασφαλούς σύνδεσης|Ίσως δεν ισχύει το πιστοποιητικό|Έλεγξε πότε λήγει",
  ],
  [
    /enospc/i,
    "likely",
    "Write failed|The disk may be full|Check disk space",
    "Αποτυχία εγγραφής|Ο δίσκος ίσως γέμισε|Έλεγξε τον χώρο του δίσκου",
  ],
  [
    /enotfound/i,
    "likely",
    "Address not found|The service name may be wrong|Check the service address",
    "Δεν βρέθηκε διεύθυνση|Ίσως είναι λάθος το όνομα|Έλεγξε τη διεύθυνση υπηρεσίας",
  ],
  [
    /econnreset/i,
    "likely",
    "Connection lost|The other end may have disconnected|Check service restarts",
    "Χάθηκε η σύνδεση|Η άλλη πλευρά ίσως αποσυνδέθηκε|Έλεγξε για επανεκκινήσεις",
  ],
  // The general rules for a connection come after every specific one, because
  // Node reports "fetch failed" together with the exact reason.
  [
    /(?:failed|lost|error).*connection|connection.*(?:failed|lost|error)/i,
    "likely",
    "Connection failed|Another service may be unavailable|Check that it is running",
    "Η σύνδεση απέτυχε|Ίσως δεν λειτουργεί άλλη υπηρεσία|Έλεγξε αν λειτουργεί",
  ],
  [
    /network|failed fetch|fetch failed|load failed/i,
    "likely",
    "Request failed|The connection may have failed|Try from another network",
    "Αποτυχία αιτήματος|Πιθανή διακοπή σύνδεσης|Δοκίμασε από άλλο δίκτυο",
  ],
  [
    /^\S+ referenceerror/i,
    "likely",
    "Part of the app is missing|A file may not have loaded|Check the last update",
    "Λείπει κομμάτι της εφαρμογής|Ίσως δεν φορτώθηκε κάποιο αρχείο|Έλεγξε την τελευταία αλλαγή",
  ],
  [
    /aborted|aborterror/i,
    "certain",
    "Action stopped|The request was cancelled|Check what cancelled it",
    "Η ενέργεια σταμάτησε|Το αίτημα ακυρώθηκε|Έλεγξε τι το ακύρωσε",
  ],
  [
    /call stack|stack size|recursion/i,
    "likely",
    "Too many steps|An action may repeat itself|Check for repeated calls",
    "Πάρα πολλά βήματα|Πιθανή επανάληψη ενέργειας|Έλεγξε για επαναλήψεις",
  ],
  [
    /securityerror|cors/i,
    "likely",
    "Browser blocked access|A safety setting may prevent access|Check allowed sites",
    "Ο περιηγητής εμπόδισε την πρόσβαση|Πιθανός περιορισμός ασφαλείας|Έλεγξε τους επιτρεπόμενους ιστοτόπους",
  ],
  [
    /syntaxerror/i,
    "likely",
    "Instructions unreadable|A file may be incomplete|Check the latest changes",
    "Δυσανάγνωστες οδηγίες|Ίσως λείπει μέρος αρχείου|Έλεγξε τις τελευταίες αλλαγές",
  ],
];
export function explain(e: EventV1 | undefined, el: boolean) {
  // The rules know the fixed list of words. A whole sentence, kept for an app
  // with messages on, is reduced to that list here and matched the same way.
  const text = e
    ? [e.type, e.error.name, words(e.error.message)].join(" ")
    : "";
  const hit = rules.find(([re]) => re.test(text));
  const confidence = hit?.[1] ?? "unknown";
  const [what, cause, action] = (
    hit?.[el ? 3 : 2] ??
    (el
      ? "Κάτι πήγε στραβά|Άγνωστη αιτία|Έλεγξε το συμβάν"
      : "Something failed|Unknown cause|Review the incident")
  ).split("|");
  return { what, cause, action, confidence };
}
// Extension point for an optional future explainer. Only scrubbed data enters.
export function extraExplanation(_issue: Readonly<EventV1>): string {
  return "";
}
