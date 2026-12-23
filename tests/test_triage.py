import unittest

from backend.triage import find_similar_issues, triage_issue


class TriageTests(unittest.TestCase):
    def test_bug_prioritisation_and_backend_routing(self):
        result = triage_issue("Production API returns 500", "Users cannot save profile changes because the API fails with an exception.")
        self.assertEqual(result["issue_type"], "Bug")
        self.assertEqual(result["priority"], "High")
        self.assertEqual(result["assigned_team"], "Backend")
        self.assertTrue(result["reasons"])

    def test_feature_and_product_default(self):
        result = triage_issue("Add a CSV export", "Allow users to export monthly reports to a CSV file.")
        self.assertEqual(result["issue_type"], "Feature")
        self.assertEqual(result["priority"], "Medium")

    def test_documentation_low_priority(self):
        result = triage_issue("Fix documentation typo", "The installation guide has a typo in the setup instructions.")
        self.assertEqual(result["issue_type"], "Documentation")
        self.assertEqual(result["priority"], "Low")

    def test_similarity_ranks_related_issue(self):
        issues = [
            {"id": 1, "issue_key": "IL-0001", "title": "Profile API returns 500 when saving", "description": "The user receives a server error when updating profile details.", "status": "Open", "priority": "High"},
            {"id": 2, "issue_key": "IL-0002", "title": "Update dashboard colours", "description": "Change the chart palette to muted blue.", "status": "Open", "priority": "Low"},
        ]
        matches = find_similar_issues("Profile endpoint server error on save", "Updating user profile triggers an API 500 response.", issues)
        self.assertTrue(matches)
        self.assertEqual(matches[0]["issue_key"], "IL-0001")

    def test_empty_similarity_is_safe(self):
        self.assertEqual(find_similar_issues("Some issue title", "A sufficiently detailed description.", []), [])


if __name__ == "__main__":
    unittest.main()
