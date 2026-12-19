import { Button, Menu } from "@mantine/core";
import classes from "./app.module.css";

export function RepositoryMenu({
  repositories,
  shown,
  choose,
}: {
  repositories: string[];
  shown: string;
  choose: (repository: string) => void;
}) {
  if (repositories.length < 2) return <span className={classes.repository}>{shown}</span>;
  return (
    <Menu position="bottom-start">
      <Menu.Target>
        <Button
          size="compact-sm"
          variant="subtle"
          className={classes.repository}
          aria-label={`Repository ${shown}`}
        >
          {shown}
        </Button>
      </Menu.Target>
      <Menu.Dropdown className={classes.branches}>
        {repositories.map((repository) => (
          <Menu.Item key={repository} onClick={() => choose(repository)}>
            {repository}
          </Menu.Item>
        ))}
      </Menu.Dropdown>
    </Menu>
  );
}
