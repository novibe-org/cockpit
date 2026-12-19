@id:read-the-legal-notice
Feature: Reading the legal notice
  As someone using the cockpit
  I read who runs it and how to reach them
  so that I know who is responsible for the service I give my repositories to.

  Scenario: The legal notice can be read from every page, without signing in
    Given the NoVibe app is installed on "acme/shop"
    When someone opens the cockpit without signing in
    Then they can read who runs the cockpit and how to reach them
