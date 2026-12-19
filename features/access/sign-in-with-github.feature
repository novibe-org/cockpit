@id:sign-in-with-github
Feature: Signing in with GitHub
  As the driver of a big project
  I sign in with my GitHub account and see the repositories I gave the NoVibe app
  so that the features, test status and plan are seen only by people GitHub lets read them.

  Scenario: Signing in shows the features of a repository the app is installed on
    Given the NoVibe app is installed on "acme/shop", which I can read
    When I sign in with GitHub
    Then I see the features on the default branch of "acme/shop"

  Scenario: Without the app on a repository I can read, I am asked to install it
    Given I can read "acme/shop", and the NoVibe app is installed on no repository
    When I sign in with GitHub
    Then I am asked to install the NoVibe app and choose the repositories it may read

  Scenario: Someone not signed in sees no features, only a way to sign in
    Given the NoVibe app is installed on "acme/shop"
    When someone opens the cockpit without signing in
    Then they see a way to sign in with GitHub, and none of the features of "acme/shop"

  @backlog
  Scenario: A repository I cannot read stays hidden, though the app is installed on it
    Given the NoVibe app is installed on "acme/payroll", which I cannot read
    When I sign in with GitHub
    Then I see nothing of "acme/payroll"

  @backlog
  Scenario: With the app on several repositories I can read, I choose which one to see
    Given the NoVibe app is installed on "acme/shop" and "acme/warehouse", both of which I can read
    When I sign in with GitHub
    Then I can choose between "acme/shop" and "acme/warehouse"

  Scenario: Signing out leaves only a way to sign in
    Given I am signed in and see the features of "acme/shop"
    When I sign out
    Then I see a way to sign in with GitHub, and none of the features of "acme/shop"

  Scenario: A session ended by signing out cannot be used again
    Given I signed in on a shared laptop and signed out again
    When someone uses the session I had on that laptop
    Then they see a way to sign in with GitHub, and none of the features of "acme/shop"
