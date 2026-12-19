@id:choose-a-repository
Feature: Choosing a repository
  As the driver of several projects
  I choose which of the repositories I gave the NoVibe app the cockpit shows, and find it there next time
  so that I see the project I am working on without looking for it each time.

  Scenario: With the app on several repositories I can read, I choose which one to see
    Given the NoVibe app is installed on "acme/shop" and "acme/warehouse", both of which I can read
    When I sign in with GitHub
    Then I can choose between "acme/shop" and "acme/warehouse"

  Scenario: The repository I chose last is shown again on the same computer
    Given I chose "acme/warehouse" in the cockpit on my laptop
    When I open the cockpit there again the next day
    Then I see the features of "acme/warehouse"

  Scenario: A remembered repository I can no longer read gives way to one I can
    Given I chose "acme/warehouse" on my laptop, and since then the NoVibe app is installed only on "acme/shop"
    When I open the cockpit there again the next day
    Then I see the features of "acme/shop", and nothing of "acme/warehouse"

  Scenario: A change to the plan of a repository I can no longer read lands nowhere
    Given I see the plan of "acme/warehouse", and the NoVibe app is then removed from it
    When I start the epic "Stocktaking" on the page still open
    Then I am told "acme/warehouse" can no longer be read, and "acme/shop" has no epic "Stocktaking"
