@id:read-the-privacy-notice
Feature: Reading the privacy notice
  As someone about to sign in to the cockpit
  I read what the cockpit keeps about me and my repositories
  so that I decide whether to sign in knowing what it stores, for how long and with whom.

  Scenario: The privacy notice can be read without signing in
    Given the NoVibe app is installed on "acme/shop"
    When someone opens the cockpit without signing in
    Then they can read what the cockpit keeps about them, without signing in
