@id:plan-from-an-agent
Feature: Planning from an agent
  As the driver of a big project, a person or an agent
  I start epics, put features into them and read the roadmap from an agent, without opening the cockpit
  so that I plan where I work, and stakeholders see it in the cockpit.

  Scenario: An epic started from an agent shows in the cockpit
    Given the epic "Checkout"
    When the driver starts the epic "Refunds" from an agent
    Then the cockpit shows "Checkout", then "Refunds"

  Scenario: A feature put into an epic from an agent shows in it
    Given the epic "Checkout", and the default branch holds "Refunding a payment" with the id "refund-a-payment"
    When the driver puts "refund-a-payment" into "Checkout" from an agent
    Then the cockpit shows "Refunding a payment" in "Checkout"

  Scenario: The roadmap read from an agent lists the epics in order, each with its feature ids
    Given the epic "Checkout" holds "pay-with-a-saved-card" and "refund-a-payment", then the epic "Loyalty" holds none
    When the driver reads the roadmap from an agent
    Then it reads "Checkout" with "pay-with-a-saved-card" and "refund-a-payment", then "Loyalty"

  Scenario: An agent not signed in hears nothing of the roadmap
    Given the epic "Checkout"
    When an agent not signed in with GitHub reads the roadmap
    Then it is told to sign in with GitHub, and hears nothing of "Checkout"
